use super::*;

fn document(standard: &str) -> String {
    let mut result = format!("# Pricing\nPrices per 1M tokens.\n### Standard pricing data\n| Model | Cached input | Output | Input |\n| --- | --- | --- | --- |\n{standard}\n");
    for tier in ["Batch", "Flex", "Fast", "Ultrafast"] {
        result.push_str(&format!("### {tier} pricing data\n| Model | Input | Output | Cached input |\n| --- | --- | --- | --- |\n| gpt-fixture | $3 | $0 | - |\n"));
    }
    result
}

#[test]
fn fallback_tracks_standard_and_rechecks_when_official_tier_arrives() {
    let mut book = Book::default();
    let mut deps = Dependencies::default();
    let cost = |book: &Book, at, deps: &mut Dependencies| book.estimate(
        Some("gpt-6.1-terra"), Some("ultrafast"), 100_000, 0, 0, None, Some(at), deps
    );
    assert!((cost(&book, 1000, &mut deps).unwrap() - 0.6).abs() < 1e-10);
    assert!(deps.missing);
    let old_stamp = deps.stamp(&book);
    let rows = vec![official::Row {
        key: Key { model: "gpt-6.1-terra".into(), tier: "ultrafast".into(), long: false },
        rates: Rates { input: Some(4.0), output: Some(20.0), cached: Some(0.2), write_30m: None, write_12h: None },
        effective: None, expires: None,
    }];
    assert!(book.apply(rows, 2000));
    assert!((cost(&book, 1000, &mut Dependencies::default()).unwrap() - 0.6).abs() < 1e-10);
    assert!((cost(&book, 2000, &mut Dependencies::default()).unwrap() - 0.4).abs() < 1e-10);
    let mut later = Dependencies::default();
    cost(&Book::default(), 2000, &mut later);
    assert_ne!(later.stamp(&book), later.stamp(&Book::default()));
    assert_eq!(old_stamp, deps.stamp(&book));
}

#[test]
fn prices_each_settlement_and_corrects_only_the_affected_span() {
    let mut book = Book::default();
    let estimate = |book: &Book, model: &str, at, deps: &mut Dependencies| {
        book.estimate(Some(model), None, 1_000_000, 0, 0, None, Some(at), deps)
    };
    let mut past = Dependencies::default();
    let mut corrected = Dependencies::default();
    let mut other = Dependencies::default();
    assert_eq!(estimate(&book, "gpt-5.6-sol", 999, &mut past), Some(8.0));
    assert_eq!(
        estimate(&book, "gpt-5.6-sol", 1500, &mut corrected),
        Some(8.0)
    );
    assert_eq!(estimate(&book, "gpt-5.4", 2000, &mut other), Some(5.0));
    let (past_stamp, other_stamp) = (past.stamp(&book), other.stamp(&book));
    let changed = document("| gpt-5.6-sol | $0.5 | $30 | $5 |\n| gpt-fixture | - | $0 | $0 |");
    assert!(book.apply(official::parse(&changed).unwrap(), 2000));
    assert!(!book.apply(official::parse(&changed).unwrap(), 3000));
    let mut across = Dependencies::default();
    let cost: f64 = [1000, 1999, 2000, 2001]
        .into_iter()
        .map(|at| estimate(&book, "gpt-5.6-sol", at, &mut across).unwrap())
        .sum();
    assert_eq!(cost, 26.0);
    assert!(across.observed(&book));
    let mut missing = Dependencies::default();
    assert_eq!(estimate(&book, "gpt-fixture", 1999, &mut missing), None);
    assert_eq!(
        estimate(&book, "gpt-fixture", 2000, &mut missing),
        Some(0.0)
    );
    assert_eq!(
        book.estimate(
            Some("gpt-fixture"),
            None,
            10,
            10,
            0,
            None,
            Some(2000),
            &mut missing
        ),
        None
    );
    assert!(missing.missing);
    let mut no_timestamp = Dependencies::default();
    assert_eq!(
        book.estimate(
            Some("gpt-5.6-sol"),
            None,
            100,
            0,
            0,
            None,
            None,
            &mut no_timestamp
        ),
        None
    );
    assert!(!no_timestamp.missing);
    let dir = tempfile::tempdir().unwrap();
    save(dir.path(), &book, 2000).unwrap();
    let reopened = read(dir.path()).unwrap();
    assert_eq!(reopened.attempted, Some(2000));
    let mut book = Arc::try_unwrap(reopened.book).unwrap();
    assert_eq!(
        estimate(&book, "gpt-5.6-sol", 1999, &mut Dependencies::default()),
        Some(8.0)
    );
    assert_eq!(
        estimate(&book, "gpt-5.6-sol", 2000, &mut Dependencies::default()),
        Some(5.0)
    );
    let earlier = document("| gpt-5.6-sol (effective 1970-01-01T00:00:01.500Z) | $0.5 | $30 | $5 |\n| gpt-fixture | - | $0 | $0 |");
    let old = corrected.stamp(&book);
    assert!(book.apply(official::parse(&earlier).unwrap(), 3000));
    assert_ne!(corrected.stamp(&book), old);
    assert_eq!(past.stamp(&book), past_stamp);
    assert_eq!(other.stamp(&book), other_stamp);
    assert_eq!(
        estimate(&book, "gpt-5.6-sol", 1499, &mut Dependencies::default()),
        Some(8.0)
    );
    assert_eq!(
        estimate(&book, "gpt-5.6-sol", 1500, &mut Dependencies::default()),
        Some(5.0)
    );
    assert!(!across.observed(&book));
    assert!(official::parse("<html>bad response</html>").is_err());
    assert!(official::parse(&earlier.replace("$0.5", "bad")).is_err());
    assert_eq!(
        estimate(&book, "gpt-5.6-sol", 1500, &mut Dependencies::default()),
        Some(5.0)
    );
}

#[test]
fn a_return_to_an_old_rate_keeps_both_historical_intervals() {
    let mut book = Book::default();
    let row = |rate, date| {
        official::parse(&document(&format!(
            "| gpt-5.6-sol{date} | $0.5 | $30 | ${rate} |"
        )))
        .unwrap()
    };
    let quote = |book: &Book, at| {
        book.estimate(
            Some("gpt-5.6-sol"),
            None,
            100_000,
            0,
            0,
            None,
            Some(at),
            &mut Dependencies::default(),
        )
        .unwrap()
    };
    assert!(book.apply(row(5, ""), 1000));
    assert!(book.apply(row(6, ""), 2000));
    assert_eq!(quote(&book, 1500), 0.50);

    let returned = " (effective 1970-01-01T00:00:03Z)";
    assert!(book.apply(row(5, returned), 4000));
    assert_eq!(
        [999, 1500, 2500, 3000].map(|at| quote(&book, at)),
        [0.40, 0.50, 0.60, 0.50]
    );
    assert!(!book.apply(row(5, returned), 5000));
    assert_eq!(quote(&book, 1500), 0.50);

    let mut corrected = Book::default();
    assert!(corrected.apply(row(5, ""), 1000));
    assert!(corrected.apply(row(5, " (effective 1970-01-01T00:00:01.500Z)"), 2000));
    assert_eq!(
        [1000, 1499, 1500].map(|at| quote(&corrected, at)),
        [0.40, 0.40, 0.50]
    );
}

#[test]
fn check_gate_merges_requests_and_honors_the_daily_interval_after_restart() {
    let mut state = State::default();
    assert!(state.begin(100));
    assert!(!state.begin(101));
    state.in_flight = false;
    state.attempted = Some(200);
    assert!(!state.begin(DAY + 199));
    assert!(state.begin(DAY + 200));
    assert!(!state.begin(DAY + 201));
}

#[test]
#[ignore = "validates the downloaded official Markdown without writing user data"]
fn official_markdown_sample() {
    let sample = std::fs::read_to_string(std::env::var_os("PANE_PRICE_FIXTURE").unwrap()).unwrap();
    let rows = official::parse(&sample).unwrap();
    assert!(rows.len() > 100);
    let mut book = Book::default();
    let observed = 1_796_146_000_000;
    assert!(book.apply(rows, observed));
    let mut deps = Dependencies::default();
    let quote = |book: &Book, tier, at, deps: &mut Dependencies| {
        book.estimate(
            Some("gpt-5.6-sol"),
            tier,
            100_000,
            0,
            10_000,
            Some(20_000),
            Some(at),
            deps,
        )
    };
    assert_eq!(quote(&book, None, observed - 1, &mut deps), Some(0.62));
    assert_eq!(quote(&book, None, observed, &mut deps), Some(0.825));
    assert_eq!(
        quote(&book, Some("priority"), observed, &mut deps),
        Some(1.65)
    );
    let phase = |at| {
        book.estimate(
            Some("gpt-6.2-sol"),
            Some("ultrafast"),
            100_000,
            0,
            0,
            None,
            Some(at),
            &mut Dependencies::default(),
        )
    };
    assert_eq!(phase(ULTRAFAST_LIST_PRICE_START_MS - 1), Some(0.6));
    assert_eq!(phase(ULTRAFAST_LIST_PRICE_START_MS), Some(1.2));
    assert!(!book.apply(official::parse(&sample).unwrap(), observed + DAY));
    println!(
        "validated {} explicit rate timelines from the downloaded document",
        book.0.len()
    );
}
