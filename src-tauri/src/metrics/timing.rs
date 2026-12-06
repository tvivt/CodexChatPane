use super::{interval_sum, Request, Summary};

// Turn start and tool-result readiness are observable proxies, not network dispatch timestamps.
pub(super) fn requests(
    requests: &mut [Request],
    turn_start: Option<i64>,
    tools: &[(i64, i64)],
    pending: &[i64],
) {
    let mut previous = turn_start;
    for request in requests {
        let end = request.settled_at;
        let generated = request.start_ms.or(request.end_ms);
        let mut ready = previous;
        if let Some(output) = generated {
            for &(_, returned) in tools {
                if returned <= output && ready.is_some_and(|start| returned > start) {
                    ready = Some(returned);
                }
            }
        }
        request.model_start_ms = ready;
        request.model_timing_estimated = true;
        request.model_intervals.clear();
        if request.model_excluded_reason.is_none() {
            match (ready, end) {
                (Some(start), Some(end))
                    if end > start && generated.is_none_or(|at| at >= start && at <= end) =>
                {
                    let mut blocked = tools.iter().copied().collect::<Vec<_>>();
                    blocked.extend(pending.iter().map(|&start| (start, end)));
                    request.model_intervals = subtract(start, end, blocked);
                    if request.model_intervals.is_empty() {
                        request.model_excluded_reason = Some("缺少可确认的模型请求时间".into());
                    }
                }
                _ => request.model_excluded_reason = Some("缺少输入就绪或结算边界".into()),
            }
        }
        previous = end;
    }
}

fn subtract(start: i64, end: i64, mut blocked: Vec<(i64, i64)>) -> Vec<(i64, i64)> {
    blocked.sort_unstable();
    let mut cursor = start;
    let mut result = vec![];
    for (s, e) in blocked {
        if e <= cursor || s >= end {
            continue;
        }
        if s > cursor {
            result.push((cursor, s.min(end)));
        }
        cursor = cursor.max(e).min(end);
    }
    if cursor < end {
        result.push((cursor, end));
    }
    result
}

pub(super) fn summary(summary: &mut Summary, requests: &[Request]) {
    summary.model_wait_ms = (!requests.is_empty()).then_some(0);
    for request in requests {
        let wait = request
            .first_output_ms
            .zip(request.model_start_ms)
            .filter(|(first, start)| {
                first >= start && request.settled_at.is_some_and(|end| *first <= end)
            })
            .filter(|_| {
                request.model_excluded_reason.is_none() && !request.model_intervals.is_empty()
            })
            .map(|(first, _)| {
                interval_sum(
                    request
                        .model_intervals
                        .iter()
                        .filter_map(|&(s, e)| (first > s).then_some((s, e.min(first))))
                        .collect(),
                )
            });
        summary.model_wait_ms = summary
            .model_wait_ms
            .zip(wait)
            .map(|(sum, wait)| sum + wait);
    }
    summary.recorded_output_tokens = requests.iter().try_fold(0u64, |total, r| {
        if matches!(
            r.model_excluded_reason.as_deref(),
            Some("用量冲突" | "用量字段无效" | "日志段不完整")
        ) {
            None
        } else {
            total.checked_add(r.output_tokens?)
        }
    });
    for request in requests
        .iter()
        .filter(|r| r.model_excluded_reason.is_none() && !r.model_intervals.is_empty())
    {
        if let Some(output) = request.output_tokens {
            summary.timed_request_count += 1;
            summary.timed_output_tokens += output;
            summary.model_ms += interval_sum(request.model_intervals.clone());
            summary.request_timing_estimated |= request.model_timing_estimated;
        }
    }
    summary.request_speed = (summary.model_ms > 0)
        .then(|| summary.timed_output_tokens as f64 * 1000.0 / summary.model_ms as f64);
    summary.request_coverage = summary
        .output_tokens
        .filter(|&output| output > 0)
        .map(|output| summary.timed_output_tokens as f64 / output as f64);
}

// Input readiness and first observable output approximate dispatch/first-token times in rollout logs.
pub(super) fn waiting_current(
    summary: &mut Summary,
    start: Option<i64>,
    first: i64,
    tools: &[(i64, i64)],
    pending: &[i64],
) {
    let Some(intervals) = current_wait_intervals(start, first, tools, pending) else {
        return;
    };
    let wait = interval_sum(intervals);
    summary.model_wait_ms = if summary.request_count == 0 {
        Some(wait)
    } else {
        summary.model_wait_ms.map(|settled| settled + wait)
    };
}

fn current_wait_intervals(
    start: Option<i64>,
    first: i64,
    tools: &[(i64, i64)],
    pending: &[i64],
) -> Option<Vec<(i64, i64)>> {
    let mut start = start.filter(|&start| first >= start)?;
    for &(_, returned) in tools {
        if returned <= first {
            start = start.max(returned);
        }
    }
    let mut blocked = tools.to_vec();
    blocked.extend(pending.iter().map(|&s| (s, first)));
    Some(subtract(start, first, blocked))
}

fn remove(intervals: &[(i64, i64)], blocked: &[(i64, i64)]) -> Vec<(i64, i64)> {
    intervals
        .iter()
        .flat_map(|&(s, e)| subtract(s, e, blocked.to_vec()))
        .collect()
}

pub(super) fn phases(
    summary: &mut Summary,
    state: &super::TurnState,
    tools: &[(i64, i64)],
    now: i64,
) {
    let end = state
        .phase_completed_at
        .or(state.turn.completed_at)
        .unwrap_or(now);
    let start = state.phase_started_at.or(state.turn.started_at);
    let clip = |(start, finish): (i64, i64)| {
        let start = state
            .phase_started_at
            .or(state.turn.started_at)
            .map_or(start, |bound| start.max(bound));
        let finish = finish.min(end);
        (finish > start).then_some((start, finish))
    };
    let recorded = |kinds: &[&str]| {
        state
            .turn
            .activities
            .iter()
            .filter(|activity| kinds.contains(&activity.r#type.as_str()))
            .filter_map(|activity| {
                activity
                    .started_at
                    .zip(activity.completed_at)
                    .and_then(clip)
            })
            .collect::<Vec<_>>()
    };
    // Confirmed compaction and tool intervals own their time; display generation is independent of speed eligibility.
    let compact = recorded(&["ContextCompaction"]);
    let tools: Vec<_> = tools.iter().copied().filter_map(clip).collect();
    let tools = remove(&tools, &compact);
    let mut blocked = compact.clone();
    blocked.extend_from_slice(&tools);
    let mut generated = recorded(&["Reasoning", "AgentMessage"]);
    // Request spans also cover recorded output/tool arguments between individual item boundaries.
    generated.extend(
        state
            .turn
            .requests
            .iter()
            .filter(|request| {
                !matches!(
                    request.excluded_reason.as_deref(),
                    Some("日志段不完整" | "跨越前一请求" | "输出前段缺失")
                )
            })
            .filter_map(|request| request.start_ms.zip(request.end_ms).and_then(clip)),
    );
    let generation = remove(&generated, &blocked);
    summary.generation_elapsed_ms =
        (!generated.is_empty()).then(|| interval_sum(generation.clone()));
    summary.compaction_ms = (!compact.is_empty()).then(|| interval_sum(compact));
    summary.tool_wait_ms = interval_sum(tools.clone());
    blocked.extend_from_slice(&generation);
    if summary.model_wait_ms.is_some() {
        let mut waits = vec![];
        for (index, request) in state.turn.requests.iter().enumerate() {
            let first = if index == 0 {
                start
                    .zip(state.native_ttft)
                    .map(|(start, wait)| start.saturating_add(wait.round() as i64))
                    .or(request.first_output_ms)
            } else {
                request.first_output_ms
            };
            if let Some(first) = first {
                waits.extend(
                    request.model_intervals.iter().filter_map(|&(s, e)| {
                        (first > s).then_some((s, e.min(first))).and_then(clip)
                    }),
                );
            }
        }
        if state.turn.status == "inProgress" {
            waits.extend(
                current_wait_intervals(
                    state
                        .turn
                        .requests
                        .last()
                        .and_then(|r| r.settled_at)
                        .or(start),
                    state.candidate.outputs.iter().min().copied().unwrap_or(now),
                    &tools,
                    &[],
                )
                .unwrap_or_default()
                .into_iter()
                .filter_map(clip),
            );
        }
        summary.model_wait_ms = Some(interval_sum(remove(&waits, &blocked)));
    }
}

pub(super) fn advance(summary: &mut Summary, now: i64) {
    if let Some(at) = summary
        .model_observed_at
        .filter(|&at| summary.model_active && now >= at)
    {
        let delta = (now - at) as u64;
        summary.model_elapsed_ms = summary.model_elapsed_ms.map(|elapsed| elapsed + delta);
        if summary.model_waiting {
            summary.model_wait_ms = summary.model_wait_ms.map(|wait| wait + delta);
        }
        summary.model_observed_at = Some(now);
    }
}

pub(super) fn turn(
    summary: &mut Summary,
    start: Option<i64>,
    completed: Option<i64>,
    status: &str,
    tools: &[(i64, i64)],
    pending: &[i64],
    now: i64,
) {
    let end = if status == "inProgress" {
        Some(now)
    } else {
        completed
    };
    if let Some((start, end)) = start.zip(end).filter(|(s, e)| e >= s) {
        let mut blocked = tools.to_vec();
        blocked.extend(pending.iter().map(|&s| (s, end)));
        summary.model_elapsed_ms = Some(interval_sum(subtract(start, end, blocked)));
        summary.model_observed_at = Some(now);
        summary.model_active = status == "inProgress" && pending.is_empty();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn request(start: i64, end: i64, output: u64) -> Request {
        serde_json::from_value(json!({"responseId":format!("{start}"),"inputTokens":100,"cachedInputTokens":90,"outputTokens":output,"reasoningTokens":10,"startMs":start,"firstOutputMs":start,"endMs":end,"settledAt":end,"included":true})).unwrap()
    }
    #[test]
    fn waiting_and_reasoning_are_included_once_and_tools_are_excluded() {
        let mut rows = vec![request(5000, 10000, 250), request(22000, 25000, 100)];
        requests(&mut rows, Some(0), &[(10000, 20000)], &[]);
        assert_eq!(rows[0].model_intervals, vec![(0, 10000)]);
        assert_eq!(rows[1].model_intervals, vec![(20000, 25000)]);
        let summary = super::super::summarize(&rows);
        assert_eq!(summary.timed_output_tokens, 350);
        assert_eq!(summary.model_ms, 15000);
        assert_eq!(summary.request_speed, Some(350.0 / 15.0));
        assert!(summary.request_timing_estimated);
        assert_eq!(serde_json::to_value(summary).unwrap()["modelWaitMs"], 7000);
    }
    #[test]
    fn parallel_tools_wait_for_the_last_required_result() {
        let mut rows = vec![request(1000, 5000, 100), request(16000, 20000, 100)];
        requests(&mut rows, Some(0), &[(5000, 10000), (5000, 15000)], &[]);
        assert_eq!(rows[1].model_intervals, vec![(15000, 20000)]);
        assert_eq!(super::super::summarize(&rows).model_wait_ms, Some(2000));
    }
    #[test]
    fn current_wait_stops_at_first_output_and_skips_tools() {
        let mut value = Summary::default();
        waiting_current(&mut value, Some(0), 5000, &[], &[]);
        assert_eq!(value.model_wait_ms, Some(5000));
        waiting_current(&mut value, Some(0), 3000, &[], &[]);
        assert_eq!(value.model_wait_ms, Some(3000));
        value.request_count = 1;
        waiting_current(&mut value, Some(10000), 25000, &[(10000, 20000)], &[]);
        assert_eq!(value.model_wait_ms, Some(8000));
        waiting_current(&mut value, Some(25000), 30000, &[], &[24000]);
        assert_eq!(value.model_wait_ms, Some(8000));
        value.model_wait_ms = None;
        waiting_current(&mut value, Some(30000), 31000, &[], &[]);
        assert_eq!(
            value.model_wait_ms, None,
            "missing settled boundaries stay unknown"
        );
        let mut rows = vec![request(1000, 2000, 10)];
        rows[0].first_output_ms = Some(0);
        requests(&mut rows, Some(0), &[], &[]);
        assert_eq!(super::super::summarize(&rows).model_wait_ms, Some(0));
        rows[0].first_output_ms = None;
        assert_eq!(super::super::summarize(&rows).model_wait_ms, None);
    }
    #[test]
    fn missing_boundaries_and_conflicted_usage_are_unknown() {
        let mut rows = vec![request(5000, 10000, 250)];
        requests(&mut rows, None, &[], &[]);
        assert!(super::super::summarize(&rows).request_speed.is_none());
        let mut rows = vec![request(5000, 10000, 250)];
        super::super::exclude(&mut rows[0], "用量冲突");
        requests(&mut rows, Some(0), &[], &[]);
        assert!(super::super::summarize(&rows).request_speed.is_none());
    }
    #[test]
    fn settlement_after_tool_start_does_not_charge_tool_runtime() {
        let mut rows = vec![request(5000, 12000, 250), request(22000, 25000, 100)];
        requests(&mut rows, Some(0), &[(10000, 20000)], &[]);
        assert_eq!(rows[0].model_intervals, vec![(0, 10000)]);
        assert_eq!(rows[1].model_intervals, vec![(20000, 25000)]);
    }
    #[test]
    fn current_wait_keeps_accumulating_but_open_tools_stop_the_clock() {
        let mut summary = Summary::default();
        turn(
            &mut summary,
            Some(0),
            None,
            "inProgress",
            &[(10000, 20000)],
            &[],
            30000,
        );
        assert_eq!(summary.model_elapsed_ms, Some(20000));
        assert!(summary.model_active);
        turn(
            &mut summary,
            Some(0),
            None,
            "inProgress",
            &[],
            &[10000],
            30000,
        );
        assert_eq!(summary.model_elapsed_ms, Some(10000));
        assert!(!summary.model_active);
    }
    #[test]
    #[ignore = "Read-only replay of the explicitly supplied 2026-11-28 speed sample"]
    fn live_latest_settled_speed_at_screenshot_time() {
        use super::super::*;
        let id = "01a218a8-1572-7ee0-94f7-8f9140eb34d0";
        let turn_id = "01a21fed-6653-72b1-b8f6-9d56193eb109";
        let cutoff = timestamp(&json!("2026-11-28T02:19:52Z")).unwrap();
        let home = crate::source::codex_home().unwrap();
        let (path, _) = catalog(&home, id).unwrap();
        let mut parser = Parser::new(id);
        'segments: for (path, end) in
            crate::preview::metrics_segments(&home, id, Path::new(&path)).unwrap()
        {
            let mut reader = BufReader::new(
                crate::rollout_log::open(&path)
                    .unwrap()
                    .reader_at(0)
                    .unwrap()
                    .take(end),
            );
            let mut line = String::new();
            loop {
                line.clear();
                if reader.read_line(&mut line).unwrap() == 0 || !line.ends_with('\n') {
                    break;
                }
                if let Ok(record) = serde_json::from_str::<Value>(&line) {
                    if timestamp(&record["timestamp"]).is_some_and(|at| at > cutoff) {
                        break 'segments;
                    }
                    parser.apply(record);
                }
            }
        }
        let (turns, _, _, _, _) = parser.finish_at(cutoff);
        let turn = turns.iter().find(|turn| turn.turn_id == turn_id).unwrap();
        let request = turn
            .requests
            .iter()
            .rev()
            .find(|request| request.output_tokens.is_some())
            .unwrap();
        let latest = turn.latest_request.as_ref().unwrap();
        let average = turn.metrics.recorded_output_tokens.unwrap() as f64 * 1000.0
            / turn.metrics.model_elapsed_ms.unwrap() as f64;
        assert_eq!(
            request.settled_at,
            timestamp(&json!("2026-11-28T02:19:19.570Z"))
        );
        assert_eq!(latest.output_tokens, Some(135));
        assert_eq!(latest.model_ms, 5090);
        assert!((latest.request_speed.unwrap() - 135000.0 / 5090.0).abs() < 0.000001);
        assert_eq!(latest.request_speed.unwrap().round(), 27.0);
        assert_eq!(
            format!("{:.2}", latest.cache_hit_rate.unwrap() * 100.0),
            "97.07"
        );
        assert!((average - 42.45).abs() < 0.2);
        println!(
            "latest_sample={}",
            json!({"threadId":id,"latestTurnId":turn_id,"latestRequest":latest,"turns":[{"turnId":turn_id,"metrics":turn.metrics,"latestRequest":latest}],"settledAt":request.settled_at,"turnAverageAtCutoff":average})
        );
    }

    #[test]
    #[ignore = "Read-only replay of selected real Codex logs; prints numeric timing evidence only"]
    fn live_sleep_request_window_at_screenshot_time() {
        use super::super::*;
        let id = "01a22156-d21f-71b2-9551-8b0167acec1d";
        let turn_id = "01a221c1-896f-7111-a637-f346766ddb70";
        let cutoff = timestamp(&json!("2026-11-28T10:59:45Z")).unwrap();
        let home = crate::source::codex_home().unwrap();
        let (path, _) = catalog(&home, id).unwrap();
        let mut parser = Parser::new(id);
        'segments: for (path, end) in
            crate::preview::metrics_segments(&home, id, Path::new(&path)).unwrap()
        {
            let mut reader = BufReader::new(
                crate::rollout_log::open(&path)
                    .unwrap()
                    .reader_at(0)
                    .unwrap()
                    .take(end),
            );
            let mut line = String::new();
            loop {
                line.clear();
                if reader.read_line(&mut line).unwrap() == 0 || !line.ends_with('\n') {
                    break;
                }
                if let Ok(record) = serde_json::from_str::<Value>(&line) {
                    if timestamp(&record["timestamp"]).is_some_and(|at| at > cutoff) {
                        break 'segments;
                    }
                    parser.apply(record);
                }
            }
        }
        let sleeping = parser
            .calls
            .values()
            .any(|call| call.turn == turn_id && call.end.is_none() && call.name.contains("sleep"));
        let (turns, _, _, _, _) = parser.clone().finish_at(cutoff);
        let turn = turns.iter().find(|turn| turn.turn_id == turn_id).unwrap();
        let rows: Vec<_> = turn
            .requests
            .iter()
            .rev()
            .filter(|r| {
                r.settled_at.is_some()
                    && r.output_tokens.is_some()
                    && r.model_excluded_reason.is_none()
                    && !r.model_intervals.is_empty()
            })
            .take(3)
            .cloned()
            .collect();
        let window = summarize(&rows);
        assert!(sleeping);
        assert_eq!(rows.len(), 3);
        assert!(window.request_speed.unwrap() > 0.0);
        assert_eq!(window.timed_output_tokens, 5287);
        assert_eq!(window.model_ms, 137874);
        assert_eq!(turn.recent_request_speed, window.request_speed);
        let (later, _, _, _, _) = parser.finish_at(cutoff + 60000);
        assert_eq!(
            later
                .iter()
                .find(|turn| turn.turn_id == turn_id)
                .unwrap()
                .recent_request_speed,
            turn.recent_request_speed
        );
        println!(
            "sleep_sample={}",
            json!({"threadId":id,"turnId":turn_id,"samples":rows.iter().map(|r|json!({"responseId":r.response_id,"output":r.output_tokens,"modelMs":interval_sum(r.model_intervals.clone()),"settledAt":r.settled_at})).collect::<Vec<_>>(),"output":window.timed_output_tokens,"modelMs":window.model_ms,"speed":window.request_speed,"latestRequest":turn.latest_request.as_ref().unwrap().request_speed})
        );
    }

    #[test]
    #[ignore = "Read-only replay of selected real Codex logs; prints numeric timing evidence only"]
    fn live_waiting_speed_replay() {
        use super::super::*;
        let home = crate::source::codex_home().unwrap();
        let ids =
            std::env::var("CODEX_PANE_TIMING_THREADS").expect("set explicit sample thread IDs");
        for id in ids.split(',') {
            let (path, data) = catalog(&home, id).unwrap();
            let mut parser = Parser::new(id);
            for (path, end) in
                crate::preview::metrics_segments(&home, id, Path::new(&path)).unwrap()
            {
                let mut reader = BufReader::new(
                    crate::rollout_log::open(&path)
                        .unwrap()
                        .reader_at(0)
                        .unwrap()
                        .take(end),
                );
                let mut line = String::new();
                loop {
                    line.clear();
                    if reader.read_line(&mut line).unwrap() == 0 || !line.ends_with('\n') {
                        break;
                    }
                    if let Ok(record) = serde_json::from_str::<Value>(&line) {
                        parser.apply(record);
                    }
                }
            }
            let (turns, _, _, _, _) = parser.finish_at(data.as_of);
            let suffixes = std::env::var("CODEX_PANE_TIMING_TURNS").unwrap_or_default();
            let selected: Vec<_> = turns
                .iter()
                .filter(|turn| {
                    if suffixes.is_empty() {
                        Some(&turn.turn_id) == turns.last().map(|t| &t.turn_id)
                    } else {
                        suffixes
                            .split(',')
                            .any(|suffix| turn.turn_id.ends_with(suffix))
                    }
                })
                .collect();
            assert_eq!(
                selected.len(),
                if suffixes.is_empty() {
                    1
                } else {
                    suffixes.split(',').count()
                }
            );
            for turn in selected {
                let summary = &turn.metrics;
                for r in &turn.requests {
                    if let (Some(output), Some(start), Some(end)) =
                        (r.output_tokens, r.model_start_ms, r.settled_at)
                    {
                        if r.model_excluded_reason.is_none() {
                            assert!(r
                                .model_intervals
                                .iter()
                                .all(|&(s, e)| s >= start && e <= end && e > s));
                            assert!(summarize(std::slice::from_ref(r)).request_speed.is_some());
                            assert_eq!(
                                summarize(std::slice::from_ref(r)).timed_output_tokens,
                                output
                            );
                        }
                    }
                }
                let last = turn
                    .requests
                    .last()
                    .map(|r| summarize(std::slice::from_ref(r)));
                let expected = if turn.turn_id.ends_with("cbd0f91b") {
                    Some((1797882, 170391, None, 1384348))
                } else if turn.turn_id.ends_with("45a74295") {
                    Some((30954, 4021, None, 30954))
                } else if turn.turn_id.ends_with("cf251e85") {
                    Some((556407, 178799, Some(113431), 450718))
                } else if turn.turn_id.ends_with("f7d717af") {
                    Some((1754569, 493997, None, 1754569))
                } else {
                    None
                };
                if let Some((generation, wait, compaction, speed_generation)) = expected {
                    assert_eq!(summary.generation_elapsed_ms, Some(generation));
                    assert_eq!(summary.model_wait_ms, Some(wait));
                    assert_eq!(summary.compaction_ms, compaction);
                    assert_eq!(
                        summary.generation_ms, speed_generation,
                        "speed samples remain unchanged"
                    );
                }
                println!(
                    "{}",
                    serde_json::json!({"threadId":id,"turnId":turn.turn_id,"status":turn.status,"asOf":data.as_of,"turns":turns.len(),"summary":summary,"latestRequest":last})
                );
            }
        }
    }
}
