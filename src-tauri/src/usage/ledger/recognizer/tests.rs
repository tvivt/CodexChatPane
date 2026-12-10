use super::*;
use serde_json::json;

fn sample(id: i64, at: i64, used: f64, deadline: i64) -> Sample {
    Sample {
        id,
        at: at * 1000,
        until: at * 1000,
        account_boundary: false,
        value: serde_json::from_value(json!({
            "account_id":"test","plan_type":"plus","observation_source":"online-mcp",
            "primary":{"used_percent":used,"window_minutes":300,"resets_at":deadline}
        }))
        .unwrap(),
    }
}
fn ended(state: &State) -> Vec<Cycle> {
    state
        .cycles()
        .into_iter()
        .filter(|c| c.ended_at.is_some())
        .collect()
}

#[test]
fn reset_identity_does_not_depend_on_machine_local_sample_numbers(){
    let a=vec![sample(1,10,80.0,1000),sample(2,20,80.0,1000),sample(3,30,10.0,2000),sample(4,40,12.0,2000)];
    let mut b=a.clone();for point in &mut b{point.id+=1000;}
    assert_eq!(ended(&derive(&a))[0].notice_id,ended(&derive(&b))[0].notice_id);
}

#[test]
fn weekly_gap_crossing_expiry_is_pending_and_cache_replay_preserves_identity() {
    let start = 1_000_000;
    let expiry = start + 604800;
    let next_start = expiry + 80_000;
    let point = |id, at, used, deadline| {
        let mut value = sample(id, at, used, deadline);
        value.value.primary.as_mut().unwrap().window_minutes = 10080;
        value
    };
    let mut samples = vec![
        point(1, expiry - 7200, 40.0, expiry),
        point(2, expiry - 3600, 41.0, expiry),
        point(3, next_start + 30, 0.0, next_start + 604800),
        point(4, next_start + 150, 1.0, next_start + 604800),
    ];
    let dir = tempfile::tempdir().unwrap();
    let db = crate::usage::database(dir.path()).unwrap();
    let state = resolve(&db, "test", "pending", &samples, None, &[]).unwrap();
    let closing = ended(&state).pop().unwrap();
    assert_eq!(closing.reset_type.as_deref(), Some("natural_pending"));
    assert_eq!(
        closing.ended_at,
        Some(expiry * 1000),
        "pending end is explicitly the estimate, never the last old sample"
    );
    let id = closing.notice_id.clone().unwrap();
    let mut legacy = state.clone();
    legacy
        .projected
        .as_mut()
        .unwrap()
        .iter_mut()
        .find(|c| c.notice_id.as_ref() == Some(&id))
        .unwrap()
        .reset_type = Some("natural".into());
    db.execute(
        "UPDATE quota_derivations SET version=4,state=?1 WHERE account='test' AND scope='pending'",
        [serde_json::to_string(&legacy).unwrap()],
    )
    .unwrap();
    db.execute("INSERT INTO quota_ack VALUES(?1)", [&id])
        .unwrap();
    let replayed = resolve(&db, "test", "pending", &samples, None, &[]).unwrap();
    let closing = ended(&replayed).pop().unwrap();
    assert_eq!(closing.reset_type.as_deref(), Some("natural_pending"));
    assert_eq!(closing.notice_id.as_ref(), Some(&id));
    samples.extend([
        point(10, expiry - 30, 41.0, expiry),
        point(11, expiry + 10, 0.0, expiry + 604810),
        point(12, expiry + 70, 0.0, expiry + 604870),
    ]);
    samples.sort_by_key(|s| s.at);
    let refined = resolve(&db, "test", "pending", &samples, None, &[]).unwrap();
    let closing = ended(&refined).pop().unwrap();
    assert_eq!(closing.reset_type.as_deref(), Some("natural"));
    assert_eq!(closing.notice_id.as_ref(), Some(&id));
    assert_eq!(
        db.query_row(
            "SELECT COUNT(*) FROM quota_ack WHERE event_id=?1",
            [&id],
            |r| r.get::<_, i64>(0)
        )
        .unwrap(),
        1
    );
}

#[test]
fn weekly_early_threshold_compares_original_milliseconds() {
    let expiry = 2_000_000i64;
    for (offset, kind) in [(-1, "early"), (0, "early"), (1, "unknown")] {
        let mut points = vec![
            sample(1, expiry - 7200, 40.0, expiry),
            sample(2, expiry - 3600, 41.0, expiry),
            sample(3, expiry - 1800, 0.0, expiry + 604800),
            sample(4, expiry - 1800, 0.0, expiry + 604800),
        ];
        for (index, p) in points.iter_mut().enumerate() {
            p.value.primary.as_mut().unwrap().window_minutes = 10080;
            if index >= 2 {
                p.at = (expiry - 1800) * 1000 + offset + (index as i64 - 2) * 2;
                p.until = p.at;
            }
        }
        let dir = tempfile::tempdir().unwrap();
        let db = crate::usage::database(dir.path()).unwrap();
        let state = resolve(&db, "test", "precise-threshold", &points, None, &[]).unwrap();
        let end = ended(&state).pop().unwrap();
        assert_eq!(end.reset_type.as_deref(), Some(kind), "offset={offset}ms");
        assert_eq!(
            end.ended_at,
            Some((expiry - 1800) * 1000 + offset),
            "old pre-gap observation is not the reset time"
        );
    }
}

#[test]
fn weekly_first_use_is_independent_of_the_previous_reset_and_labels_the_closing_event() {
    let width = 604800;
    let old_start = 1_000_000;
    let expiry = old_start + width;
    let first_use = expiry + 77_176;
    let card_at = first_use * 1000 + 20_654_232;
    let next_use = card_at / 1000 + 36;
    let point = |id, at, used, deadline| {
        let mut value = sample(id, at, used, deadline);
        value.value.primary.as_mut().unwrap().window_minutes = 10080;
        value
    };
    let samples = vec![
        point(1, old_start + 60, 40.0, expiry),
        point(2, old_start + 180, 41.0, expiry),
        point(3, first_use - 60, 0.0, first_use - 60 + width),
        point(4, first_use + 40, 0.0, first_use + width),
        point(5, first_use + 160, 41.0, first_use + width),
        point(6, card_at / 1000 - 30, 41.0, first_use + width),
        point(7, next_use + 50, 0.0, next_use + width),
        point(8, next_use + 180, 2.0, next_use + width),
    ];
    let dir = tempfile::tempdir().unwrap();
    let db = crate::usage::database(dir.path()).unwrap();
    let card = super::super::reset_cards::CardUse {
        id: "actual-use".into(),
        account: "test".into(),
        at: card_at,
    };
    let state = resolve(&db, "test", "first-use", &samples, None, &[card]).unwrap();
    let rows = state.cycles();
    let middle = rows.iter().find(|c| c.ended_at == Some(card_at)).unwrap();
    assert_eq!(
        middle.started_at,
        Some(first_use * 1000),
        "idle time after expiry is outside the next period"
    );
    assert_eq!(middle.reset_type.as_deref(), Some("card"));
    assert_eq!(middle.remaining, 59.0);
    let current = rows.iter().find(|c| c.ended_at.is_none()).unwrap();
    assert_eq!(current.started_at, Some(next_use * 1000));
    let previous = rows
        .iter()
        .find(|c| c.ended_at == Some(expiry * 1000))
        .unwrap();
    assert_eq!(previous.started_at, Some(old_start * 1000));
    assert_eq!(previous.reset_type.as_deref(), Some("natural_pending"));
}

#[test]
fn weekly_early_threshold_is_inclusive_and_a_gap_alone_is_not_natural() {
    for (advance, expected) in [
        (1801, "early"),
        (1800, "early"),
        (1799, "unknown"),
        (-600, "natural_pending"),
    ] {
        let expiry = 2_000_000;
        let first_use = expiry - advance;
        let point = |id, at, used, deadline| {
            let mut value = sample(id, at, used, deadline);
            value.value.primary.as_mut().unwrap().window_minutes = 10080;
            value
        };
        let rows = vec![
            point(1, expiry - 7200, 40.0, expiry),
            point(2, expiry - 3600, 41.0, expiry),
            point(3, first_use + 30, 0.0, first_use + 604800),
            point(4, first_use + 150, 1.0, first_use + 604800),
        ];
        let dir = tempfile::tempdir().unwrap();
        let db = crate::usage::database(dir.path()).unwrap();
        let state = resolve(&db, "test", "threshold", &rows, None, &[]).unwrap();
        let cycle = ended(&state).pop().unwrap();
        assert_eq!(
            cycle.reset_type.as_deref(),
            Some(expected),
            "advance={advance}"
        );
        assert_eq!(
            cycle.ended_at,
            Some(if expected == "natural_pending" {
                expiry * 1000
            } else {
                first_use * 1000
            })
        );
        assert_eq!(cycle.remaining, 59.0);
    }
    let point = |id, at, used, deadline| {
        let mut value = sample(id, at, used, deadline);
        value.value.primary.as_mut().unwrap().window_minutes = 10080;
        value
    };
    let rows = vec![
        point(1, 100, 50.0, 1000),
        point(2, 200, 60.0, 1000),
        point(3, 2000, 0.0, 606800),
        point(4, 2100, 0.0, 606900),
    ];
    let dir = tempfile::tempdir().unwrap();
    let db = crate::usage::database(dir.path()).unwrap();
    let state = resolve(&db, "test", "gap", &rows, None, &[]).unwrap();
    assert_eq!(
        ended(&state)[0].reset_type.as_deref(),
        Some("natural_pending")
    );
    assert_eq!(
        state
            .cycles()
            .iter()
            .find(|c| c.ended_at.is_none())
            .unwrap()
            .started_at,
        None,
        "rolling idle deadlines and first sampling are not first use"
    );
}

#[test]
fn merged_weekly_first_use_survives_a_brief_old_snapshot_overlap() {
    let first_use=1_000_000;
    let width=604800;
    let point=|id,offset,used,deadline,source:&str| {
        let mut row=sample(id,first_use,used,deadline);
        row.at+=offset;
        row.until=row.at;
        row.value.primary.as_mut().unwrap().window_minutes=10080;
        row.value.observation_source=Some(source.into());
        row
    };
    let live_rows=vec![
        point(1,-90_000,94.0,first_use+width-60_000,"online-mcp"),
        point(2,-27_000,95.0,first_use+width-60_000,"online-mcp"),
        point(3,32_000,0.0,first_use+width,"online-mcp"),
        point(4,120_000,1.0,first_use+width,"online-mcp"),
    ];
    let dir=tempfile::tempdir().unwrap();
    let db=crate::usage::database(dir.path()).unwrap();
    let live=resolve(&db,"test","overlap-live",&live_rows,None,&[]).unwrap();
    let current=|state:&State|state.cycles().into_iter().find(|c|c.ended_at.is_none()).unwrap();
    assert_eq!(current(&live).started_at,Some(first_use*1000));
    let mut rows=live_rows.clone();
    rows.extend([
        point(-1,1_424,96.0,first_use+width-60_000,"history-log"),
        point(-2,13_446,0.0,first_use+width,"history-log"),
    ]);
    let merged=resolve(&db,"test","overlap-history",&rows,Some(&live),&[]).unwrap();
    assert_eq!(current(&merged).id,current(&live).id);
    assert_eq!(current(&merged).started_at,Some(first_use*1000),"a 1.424s old snapshot must not erase the proven first-use time");
    let mut legacy=merged.clone();
    for cycle in legacy.projected.as_mut().unwrap().iter_mut().filter(|c|c.ended_at.is_none()) {
        cycle.started_at=None;
    }
    db.execute("UPDATE quota_derivations SET state=?1 WHERE account='test' AND scope='overlap-history'",[serde_json::to_string(&legacy).unwrap()]).unwrap();
    drop(db);
    let db=crate::usage::database(dir.path()).unwrap();
    let replay=resolve(&db,"test","overlap-history",&rows,Some(&live),&[]).unwrap();
    assert_eq!(current(&replay).started_at,Some(first_use*1000),"reopening repairs a cached missing start without inventing a new cycle");
    let mut conflicting=live_rows;
    conflicting.extend([
        point(-1,6_000,96.0,first_use+width-60_000,"history-log"),
        point(-2,13_446,0.0,first_use+width,"history-log"),
    ]);
    let unknown=resolve(&db,"test","overlap-conflict",&conflicting,Some(&live),&[]).unwrap();
    assert!(current(&unknown).started_at.is_none(),"a conflict outside the existing 5s tolerance must not borrow the live start");
}

#[test]
fn weekly_deadline_jitter_within_three_minutes_keeps_the_known_start_and_no_extra_period() {
    let start = 1_000_000;
    let expiry = start + 604800;
    let point = |id, at, used, deadline| {
        let mut value = sample(id, at, used, deadline);
        value.value.primary.as_mut().unwrap().window_minutes = 10080;
        value
    };
    let dir = tempfile::tempdir().unwrap();
    let db = crate::usage::database(dir.path()).unwrap();
    let mut samples = vec![
        point(1, start + 300, 0.0, expiry),
        point(2, start + 420, 0.0, expiry),
    ];
    let first = resolve(&db, "test", "jitter", &samples, None, &[]).unwrap();
    assert_eq!(first.cycles()[0].started_at, Some(start * 1000));
    for i in 0..4 {
        samples.push(point(3 + i, start + 500 + i * 120, 0.0, expiry + 180));
    }
    let revised = resolve(&db, "test", "jitter", &samples, None, &[]).unwrap();
    assert_eq!(revised.cycles().len(), 1);
    assert_eq!(
        revised.cycles()[0].started_at,
        Some(start * 1000),
        "three-minute jitter cannot move a confirmed start"
    );
    let crossing = vec![
        point(1, start + 60, 20.0, expiry),
        point(2, start + 180, 20.0, expiry),
        point(3, expiry + 1, 20.0, expiry + 180),
        point(4, expiry + 61, 20.0, expiry + 180),
    ];
    let state = resolve(&db, "test", "crossing", &crossing, None, &[]).unwrap();
    assert!(
        ended(&state).is_empty(),
        "a small deadline correction across expiry is not independent reset evidence"
    );
}

#[test]
fn successive_idle_deadlines_can_settle_before_a_later_real_recovery() {
    let state = derive(&[
        sample(1, 10, 0.0, 1000),
        sample(2, 20, 0.0, 1060),
        sample(3, 30, 0.0, 1090),
        sample(4, 40, 20.0, 1090),
        sample(5, 50, 40.0, 1090),
        sample(6, 60, 0.0, 2000),
        sample(7, 70, 0.0, 2000),
    ]);
    let rows = ended(&state);
    assert_eq!(
        rows.len(),
        1,
        "idle deadline movements do not reset, but must not freeze consumption"
    );
    assert_eq!(rows[0].remaining, 60.0);
    assert_eq!(rows[0].notice_id.as_deref(), Some("60000-300"));
}

#[test]
fn replaying_previously_observed_history_does_not_create_a_new_notification() {
    let values = [
        sample(1, 10, 80.0, 1000),
        sample(2, 20, 80.0, 1000),
        sample(3, 30, 0.0, 2000),
        sample(4, 40, 0.0, 2000),
    ];
    let mut old = derive(&values[..2]);
    old.windows.get_mut(&300).unwrap().observed.at = 40_000;
    let mut rebuilt = derive(&values);
    rebuilt.reconcile(&old);
    assert!(rebuilt.events[0].historical);
    assert_eq!(rebuilt.events[0].id, "30000-300");
}

#[test]
fn fixed_expiry_requires_a_fresh_window_not_a_clock_or_expired_copy() {
    let mut samples = vec![
        sample(1, 10, 80.0, 100),
        sample(2, 20, 80.0, 100),
        sample(3, 110, 80.0, 100),
    ];
    let state = derive(&samples);
    assert!(ended(&state).is_empty());
    assert!(state.windows[&300].mode == Mode::Fixed);
    let mut expired = samples.clone();
    expired.push(sample(4, 120, 0.0, 90));
    expired.push(sample(5, 130, 0.0, 90));
    assert!(
        ended(&derive(&expired)).is_empty(),
        "an expired different deadline is still not a fresh natural window"
    );
    samples.push(sample(4, 120, 3.0, 400));
    let state = derive(&samples);
    let rows = ended(&state);
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].ended_at, Some(100_000));
    assert_eq!(rows[0].boundary_from, Some(110_000));
    assert_eq!(rows[0].boundary_to, Some(120_000));
    assert_eq!(rows[0].remaining, 20.0);
    assert_eq!(state.windows[&300].cycle.started_at, rows[0].ended_at);
}

#[test]
fn floating_mode_uses_time_geometry_even_with_rounded_nonzero_usage() {
    let mut samples = vec![
        sample(1, 10, 1.0, 18010),
        sample(2, 71, 1.0, 18071),
        sample(3, 136, 1.0, 18136),
    ];
    let state = derive(&samples);
    assert!(state.windows[&300].mode == Mode::Floating);
    assert!(ended(&state).is_empty());
    samples.push(sample(4, 20_000, 2.0, 38_000));
    samples.push(sample(5, 20_060, 5.0, 38_000));
    samples.push(sample(6, 20_120, 7.0, 38_000));
    let state = derive(&samples);
    assert!(
        ended(&state).is_empty(),
        "anchoring an idle deadline never creates the missing initial reset"
    );
    assert!(state.windows[&300].mode == Mode::Fixed);
    assert_eq!(state.windows[&300].cycle.started_at, None);
}

#[test]
fn sustained_deadline_only_changes_remain_candidates_and_normal_observation_can_retract_them() {
    let mut samples = vec![
        sample(1, 10, 30.0, 1000),
        sample(2, 20, 30.0, 1000),
        sample(3, 30, 30.0, 1030),
        sample(4, 40, 30.0, 1030),
        sample(5, 50, 30.0, 1030),
    ];
    let state = derive(&samples);
    assert!(ended(&state).is_empty());
    assert_eq!(
        state.windows[&300].last.deadline,
        Some(1_030_000),
        "consistent observations update the current window without creating a reset"
    );
    assert_eq!(
        state.windows[&300].candidate.as_ref().unwrap().reason,
        "deadline-only"
    );
    samples.push(sample(6, 60, 31.0, 1000));
    let state = derive(&samples);
    assert!(ended(&state).is_empty());
    assert!(state.windows[&300].candidate.is_none());
    assert_eq!(state.windows[&300].cycle.remaining, 69.0);
}

#[test]
fn a_pre_expiry_deadline_candidate_does_not_become_a_natural_reset_just_by_persisting() {
    let state = derive(&[
        sample(1, 10, 30.0, 1000),
        sample(2, 20, 30.0, 1000),
        sample(3, 30, 30.0, 1030),
        sample(4, 40, 30.0, 1030),
        sample(5, 1001, 30.0, 1030),
    ]);
    assert!(ended(&state).is_empty());
    assert!(state.windows[&300].candidate.is_some());
    let unknown = derive(&[
        sample(1, 10, 30.0, 1000),
        sample(2, 30, 30.0, 1030),
        sample(3, 40, 30.0, 1030),
        sample(4, 50, 30.0, 1030),
        sample(5, 1010, 0.0, 3000),
        sample(6, 1020, 0.0, 3000),
    ]);
    let events = ended(&unknown);
    assert_eq!(events.len(), 1);
    assert_eq!(events[0].reset_type.as_deref(),Some("early"),"a later recovery uses the newly observed fixed window, never retroactively certifies the original deadline");
}

#[test]
fn recovery_is_confirmed_then_uses_the_last_valid_pre_reset_observation() {
    let mut samples = vec![
        sample(1, 10, 80.0, 1000),
        sample(2, 20, 80.0, 1000),
        sample(3, 30, 10.0, 2000),
    ];
    assert!(ended(&derive(&samples)).is_empty());
    samples.push(sample(4, 40, 12.0, 2000));
    let state = derive(&samples);
    let events = ended(&state);
    assert_eq!(events.len(), 1);
    assert_eq!(events[0].notice_id.as_deref(), Some("30000-300"));
    assert_eq!(events[0].ended_at, Some(20_000));
    assert_eq!(events[0].boundary_to, Some(30_000));
    assert_eq!(events[0].remaining, 20.0);
    assert_eq!(state.windows[&300].cycle.started_at, Some(20_000));
    samples.push(sample(5, 8000, 12.0, 2000));
    let state = derive(&samples);
    assert_eq!(state.windows[&300].cycle.started_at, Some(20_000));
}

#[test]
fn interleaved_old_values_missing_fields_and_source_conflicts_do_not_replace_the_valid_window() {
    let mut samples = vec![
        sample(1, 10, 80.0, 1000),
        sample(2, 20, 80.0, 1000),
        sample(3, 30, 0.0, 2000),
        sample(4, 40, 0.0, 2000),
        sample(5, 50, 80.0, 1000),
    ];
    let mut conflict = sample(6, 60, 0.0, 3000);
    conflict.value.observation_source = Some("history-log".into());
    samples.push(conflict);
    let mut missing = sample(7, 70, 0.0, 2000);
    missing.value.primary.as_mut().unwrap().resets_at = None;
    missing.value.plan_type = None;
    samples.push(missing);
    let state = derive(&samples);
    assert_eq!(ended(&state).len(), 1);
    assert_eq!(state.windows[&300].last.deadline, Some(2_000_000));
    assert!(state.windows[&300].candidate.is_some());
    assert_eq!(state.windows[&300].last.plan.as_deref(), Some("plus"));
    samples.push(sample(8, 80, 1.0, 2000));
    let state = derive(&samples);
    assert_eq!(ended(&state).len(), 1);
    assert!(state.windows[&300].candidate.is_none());
}

#[test]
fn a_card_is_independent_of_percentage_and_deadline_threshold_but_needs_a_window() {
    let mut before = sample(1, 10, 0.0, 1000);
    before.value.reset_credits = serde_json::from_value(
        json!({"availableCount":1,"credits":[{"id":"card","status":"available"}]}),
    )
    .ok();
    before.value.secondary = Some(
        serde_json::from_value(json!({"used_percent":50,"window_minutes":10080,"resets_at":8000}))
            .unwrap(),
    );
    let mut after = before.clone();
    after.id = 2;
    after.at = 20_000;
    after.until = 20_000;
    after.value.primary.as_mut().unwrap().resets_at = Some(1001);
    after.value.reset_credits = serde_json::from_value(
        json!({"availableCount":0,"credits":[{"id":"card","status":"consumed"}]}),
    )
    .ok();
    let state = derive(&[before.clone(), after]);
    assert_eq!(
        ended(&state).len(),
        1,
        "one-second window update and same-card proof suffice for the single affected window"
    );
    assert_eq!(ended(&state)[0].minutes, 300);
    assert_eq!(ended(&state)[0].reset_type.as_deref(), Some("card"));
    let mut after = before.clone();
    after.id = 2;
    after.at = 20_000;
    after.until = 20_000;
    after.value.reset_credits =
        serde_json::from_value(json!({"availableCount":0,"credits":[]})).ok();
    assert!(ended(&derive(&[before, after])).is_empty());
}

#[test]
fn an_unused_floating_window_still_accepts_a_scoped_redemption() {
    let mut samples = vec![
        sample(1, 10, 0.0, 18010),
        sample(2, 70, 0.0, 18070),
        sample(3, 130, 0.0, 18130),
        sample(4, 190, 0.0, 18190),
    ];
    for row in &mut samples {
        row.value.reset_credits = serde_json::from_value(
            json!({"availableCount":1,"credits":[{"id":"card","status":"available"}]}),
        )
        .ok();
    }
    assert!(derive(&samples[..3]).windows[&300].mode == Mode::Floating);
    samples[3].value.reset_credits = serde_json::from_value(
        json!({"availableCount":0,"credits":[{"id":"card","status":"redeemed"}]}),
    )
    .ok();
    let state = derive(&samples);
    let rows = ended(&state);
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].reset_type.as_deref(), Some("card"));
    assert_eq!(rows[0].remaining, 100.0);
    assert_eq!(state.events[0].card_ids, vec!["card"]);
}

#[test]
fn consistent_cli_fallback_can_confirm_an_event_after_an_mcp_window() {
    for kind in ["early", "natural", "card"] {
        let used = if kind == "card" { 0.0 } else { 80.0 };
        let mut samples = vec![sample(1, 10, used, 100), sample(2, 20, used, 100)];
        let mut first = sample(3, if kind == "natural" { 110 } else { 30 }, 0.0, 2000);
        first.value.observation_source = Some("cli-fallback".into());
        if kind == "card" {
            for row in &mut samples {
                row.value.reset_credits = serde_json::from_value(
                    json!({"availableCount":1,"credits":[{"id":"card","status":"available"}]}),
                )
                .ok();
            }
            first.value.reset_credits = serde_json::from_value(
                json!({"availableCount":0,"credits":[{"id":"card","status":"consumed"}]}),
            )
            .ok();
        }
        let mut confirmed = first.clone();
        confirmed.id = 4;
        confirmed.at += 10_000;
        confirmed.until = confirmed.at;
        samples.push(first);
        assert!(
            ended(&derive(&samples)).is_empty(),
            "first lower-priority source conflict remains pending"
        );
        samples.push(confirmed);
        let state = derive(&samples);
        assert_eq!(ended(&state).len(), 1, "{kind}");
        assert_eq!(ended(&state)[0].reset_type.as_deref(), Some(kind));
        assert_eq!(ended(&state)[0].notice_id.as_deref(), Some(format!("{}-300",samples[2].at).as_str()));
    }
}

#[test]
fn candidate_mode_and_event_identity_survive_reopening_and_history_refinement() {
    let dir = tempfile::tempdir().unwrap();
    let samples = vec![
        sample(1, 10, 80.0, 1000),
        sample(2, 20, 80.0, 1000),
        sample(3, 30, 0.0, 2000),
        sample(4, 40, 0.0, 2000),
    ];
    let db = crate::usage::database(dir.path()).unwrap();
    let pending = resolve(&db, "test", "live", &samples[..3], None, &[]).unwrap();
    assert!(pending.windows[&300].candidate.is_some());
    drop(db);
    let db = crate::usage::database(dir.path()).unwrap();
    let live = resolve(&db, "test", "live", &samples, None, &[]).unwrap();
    assert_eq!(ended(&live)[0].notice_id.as_deref(), Some("30000-300"));
    let mut historical = sample(-25, 25, 0.0, 2000);
    historical.value.observation_source = Some("history-log".into());
    let mut merged = samples.clone();
    merged.push(historical);
    let history = resolve(&db, "test", "history", &merged, Some(&live), &[]).unwrap();
    assert_eq!(ended(&history)[0].notice_id.as_deref(), Some("30000-300"));
    assert_eq!(history.events[0].after.at, 25_000);
    assert!(!history.events[0].historical);
    let again = resolve(&db, "test", "history", &merged, Some(&live), &[]).unwrap();
    assert_eq!(ended(&again)[0].notice_id, ended(&history)[0].notice_id);
    assert!(again.windows[&300].candidate.is_none());
}

#[test]
fn reconsumption_long_gaps_and_unknown_accounts_do_not_invent_missing_events() {
    let samples = vec![
        sample(1, 10, 20.0, 1000),
        sample(2, 20, 20.0, 1000),
        sample(3, 30, 30.0, 2000),
        sample(4, 50, 31.0, 2000),
    ];
    let state = derive(&samples);
    assert!(ended(&state).is_empty());
    assert!(state.windows[&300].candidate.is_some());
    let mut unknown = vec![
        sample(1, 10, 80.0, 1000),
        sample(2, 20, 80.0, 1000),
        sample(3, 1_000_000, 0.0, 2_000_000),
        sample(4, 1_000_010, 0.0, 2_000_000),
    ];
    let state = derive(&unknown);
    assert_eq!(ended(&state).len(), 1);
    assert!(ended(&state)[0].incomplete);
    for row in &mut unknown {
        row.value.account_id = None;
    }
    let state = derive(&unknown);
    assert!(ended(&state).is_empty());
    assert!(state.windows[&300].cycle.incomplete);
}

#[test]
fn a_recovery_that_returns_to_the_old_deadline_cannot_confirm_the_anomalous_window() {
    let state = derive(&[
        sample(1, 10, 80.0, 1000),
        sample(2, 20, 80.0, 1000),
        sample(3, 30, 0.0, 2000),
        sample(4, 40, 1.0, 1000),
        sample(5, 50, 2.0, 1000),
    ]);
    assert!(ended(&state).is_empty());
    assert!(state.windows[&300].candidate.is_some());
}

#[test]
fn plan_changes_keep_the_period_but_account_boundaries_remain_separate() {
    let mut plan = sample(2, 20, 30.0, 1000);
    plan.value.plan_type = Some("pro".into());
    let mut returned = sample(3, 30, 30.0, 1000);
    returned.value.plan_type = Some("pro".into());
    returned.account_boundary = true;
    let state = derive(&[sample(1, 10, 30.0, 1000), plan, returned]);
    let events = ended(&state);
    assert_eq!(events.len(), 1);
    assert!(events.iter().all(|c| matches!(
        c.reset_type.as_deref(),
        Some("account_changed")
    )));
    assert_eq!(state.windows[&300].cycle.started_at, Some(30_000));
    assert!(state.windows[&300].cycle.incomplete);
}

#[test]
fn plan_change_replays_legacy_cache_without_losing_known_start_or_new_balance() {
    let start = 1_795_695_900;
    let expiry = start + 604800;
    let point = |id, at, used, deadline, plan: &str| {
        let mut row = sample(id, at, used, deadline);
        row.value.primary.as_mut().unwrap().window_minutes = 10080;
        row.value.plan_type = Some(plan.into());
        row
    };
    let mut samples = vec![
        point(1,start+60,40.0,expiry,"plus"),
        point(2,start+180,41.0,expiry,"plus"),
    ];
    let dir = tempfile::tempdir().unwrap();
    let db = crate::usage::database(dir.path()).unwrap();
    let first = resolve(&db,"test","plan",&samples,None,&[]).unwrap();
    assert_eq!(first.cycles()[0].started_at,Some(start*1000));
    let changed = point(3,start+172800,10.0,expiry,"pro");
    let mut legacy = first.clone();
    let mut window = legacy.windows.remove(&10080).unwrap();
    let before = window.last.clone();
    let mut after = before.clone();
    after.id = changed.id;
    after.at = changed.at;
    after.used = 10.0;
    after.plan = Some("pro".into());
    legacy.reset(&mut window,&before,&after,&after,"plan_changed",None);
    legacy.windows.insert(10080,window);
    samples.push(changed);
    db.execute("UPDATE quota_derivations SET version=5,inputs=?1,fingerprint=?2,state=?3 WHERE account='test' AND scope='plan'",params![samples.len(),fingerprint(&observations(&samples)).unwrap(),serde_json::to_string(&legacy).unwrap()]).unwrap();
    let replayed = resolve(&db,"test","plan",&samples,None,&[]).unwrap();
    let cycle = replayed.cycles().pop().unwrap();
    assert_eq!(replayed.cycles().len(),1);
    assert_eq!(cycle.started_at,Some(start*1000));
    assert_eq!(cycle.scheduled_reset,Some(expiry*1000));
    assert_eq!(cycle.remaining,90.0);
    assert!(cycle.ended_at.is_none());
    let again = resolve(&db,"test","plan",&samples,None,&[]).unwrap();
    assert_eq!(again.cycles()[0].started_at,cycle.started_at);
    samples.extend([
        point(4,expiry+30,0.0,expiry+604800,"pro"),
        point(5,expiry+150,1.0,expiry+604800,"pro"),
    ]);
    let next = resolve(&db,"test","plan",&samples,None,&[]).unwrap();
    assert_eq!(next.cycles().len(),2);
    let closed = ended(&next).pop().unwrap();
    assert_eq!(closed.started_at,Some(start*1000));
    assert_eq!(closed.ended_at,Some(expiry*1000));
    let current = next.cycles().into_iter().find(|c|c.ended_at.is_none()).unwrap();
    assert_eq!(current.started_at,Some(expiry*1000));
    assert_eq!(current.remaining,99.0);
    let unknown = resolve(&db,"test","observation",&samples[2..3],None,&[]).unwrap();
    assert_eq!(unknown.cycles()[0].started_at,None);
    assert_eq!(unknown.cycles()[0].observed_start,samples[2].at);
}

#[test]
fn account_observation_does_not_erase_an_earlier_verified_week_start() {
    let start = 1_796_907_541;
    let expiry = start + 604800;
    let point = |id, at, boundary| {
        let mut row = sample(id, at, 3.0, expiry);
        row.value.primary.as_mut().unwrap().window_minutes = 10080;
        row.account_boundary = boundary;
        row
    };
    let mut old=point(1,start-600,false);
    old.value.primary.as_mut().unwrap().resets_at=Some(expiry-604800);
    let rows = vec![old,point(2,start+63,true),point(3,start+183,false)];
    let dir=tempfile::tempdir().unwrap();
    let db=crate::usage::database(dir.path()).unwrap();
    let state=resolve(&db,"test","account-start",&rows,None,&[]).unwrap();
    let current=state.cycles().into_iter().find(|c|c.ended_at.is_none()).unwrap();
    assert_eq!(current.started_at,Some(start*1000));
    assert_eq!(resolve(&db,"test","account-start",&rows,None,&[]).unwrap().cycles().into_iter().find(|c|c.ended_at.is_none()).unwrap().started_at,current.started_at);
}

#[test]
fn an_ambiguous_merge_never_uses_deadline_proximity_as_identity() {
    let samples = vec![
        sample(1, 10, 80.0, 1000),
        sample(2, 20, 80.0, 1000),
        sample(3, 30, 0.0, 2000),
        sample(4, 40, 0.0, 2000),
        sample(5, 50, 80.0, 2000),
        sample(6, 60, 0.0, 3000),
        sample(7, 70, 0.0, 3000),
    ];
    let old = derive(&samples);
    assert_eq!(old.events.len(), 2);
    let mut revised = derive(&samples[..4]);
    revised.events[0].members.extend([6, 7]);
    revised.reconcile(&old);
    assert_eq!(
        revised.events.len(),
        2,
        "two prior reset anchors in one revised episode are ambiguous: retain the prior periods"
    );
    assert!(revised.ambiguous);
}
#[test]
fn history_cannot_silently_erase_online_reset_anchors() {
    let live = derive(&[
        sample(1, 10, 80.0, 1000),
        sample(2, 20, 80.0, 1000),
        sample(3, 30, 0.0, 2000),
        sample(4, 40, 0.0, 2000),
    ]);
    let mut damaged = State::default();
    damaged.preserve_live(&live);
    assert_eq!(damaged.events.len(), live.events.len());
    assert!(damaged.ambiguous);
    assert!(damaged
        .warnings()
        .iter()
        .any(|w| w.contains("历史合并未能保留")));
}
#[test]
fn missing_provenance_is_not_evidence_that_newer_known_account_observations_are_stale() {
    let mut older = sample(1, 10, 80.0, 1000);
    older.value.observation_source = Some("history-log".into());
    let mut next = sample(2, 30, 0.0, 2000);
    next.value.observation_source = None;
    let mut confirmed = next.clone();
    confirmed.id = 3;
    confirmed.at = 40_000;
    confirmed.until = 40_000;
    assert_eq!(ended(&derive(&[older, next, confirmed])).len(), 1);
}
#[test]
fn a_deadline_candidate_must_not_freeze_consumption_and_hide_the_next_real_reset() {
    let state = derive(&[
        sample(1, 10, 0.0, 1000),
        sample(2, 20, 0.0, 1000),
        sample(3, 30, 0.0, 1020),
        sample(4, 40, 60.0, 1020),
        sample(5, 50, 100.0, 1020),
        sample(6, 60, 0.0, 2000),
        sample(7, 70, 0.0, 2000),
    ]);
    let rows = ended(&state);
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].notice_id.as_deref(), Some("60000-300"));
    assert_eq!(rows[0].remaining, 0.0);
    assert_eq!(state.windows[&300].cycle.started_at, Some(50_000));
}
