use super::{model_id, Key, Rates, PRICE_URL};
use std::collections::{BTreeMap, BTreeSet};
use time::{
    format_description::well_known::{Iso8601, Rfc3339},
    Date, Month, OffsetDateTime, UtcOffset,
};

#[derive(Debug)]
pub(super) struct Row {
    pub key: Key,
    pub rates: Rates,
    pub effective: Option<i64>,
    pub expires: Option<i64>,
}

fn time_ms(date: OffsetDateTime) -> i64 {
    (date.unix_timestamp_nanos() / 1_000_000) as i64
}

fn iso_time(text: &str) -> Option<i64> {
    let text = text.trim().trim_matches('`');
    OffsetDateTime::parse(text, &Rfc3339)
        .ok()
        .map(time_ms)
        .or_else(|| {
            Date::parse(text, &Iso8601::DATE)
                .ok()
                .map(|date| time_ms(date.midnight().assume_utc()))
        })
}

fn dated(text: &str) -> Result<(&str, Option<i64>), String> {
    let Some((label, date)) = text.trim().split_once(" (effective ") else {
        return Ok((text.trim(), None));
    };
    let date = iso_time(date.trim_end_matches(')')).ok_or("Invalid official effective date")?;
    Ok((label, Some(date)))
}

fn promotion_boundary(body: &str, model: &str) -> Option<i64> {
    let name = model.replace('-', " ").to_ascii_lowercase();
    let name = name.replacen("gpt ", "gpt-", 1);
    let line = body.lines().find(|line| {
        line.starts_with("For ")
            && line.to_ascii_lowercase().contains(&name)
            && line.contains("Ultrafast")
            && line.contains(" starting ")
    })?;
    let (_, date) = line.split_once(" starting ")?;
    let (date, _) = date.split_once(" (Pacific time)")?;
    let (month_day, year) = date.split_once(", ")?;
    let (name, day) = month_day.split_once(' ')?;
    let month = (1..=12)
        .filter_map(|n| Month::try_from(n).ok())
        .find(|m| m.to_string() == name)?;
    let year = year.parse().ok()?;
    let date = Date::from_calendar_date(year, month, day.parse().ok()?).ok()?;
    let sunday = |month| {
        let first = Date::from_calendar_date(year, month, 1).unwrap();
        1 + (7 - first.weekday().number_days_from_sunday()) % 7
    };
    // Pacific midnight before/after the US DST transition uses the applicable offset.
    let daylight = (month > Month::March && month < Month::November)
        || (month == Month::March && date.day() > sunday(Month::March) + 7)
        || (month == Month::November && date.day() <= sunday(Month::November));
    Some(time_ms(date.midnight().assume_offset(
        UtcOffset::from_hms(if daylight { -7 } else { -8 }, 0, 0).ok()?,
    )))
}

fn rate(value: &str) -> Result<Option<f64>, String> {
    if matches!(value, "-" | "—" | "–") {
        return Ok(None);
    }
    let amount: f64 = value
        .strip_prefix('$')
        .ok_or("Missing USD rate")?
        .replace(',', "")
        .parse()
        .map_err(|_| "Invalid USD rate")?;
    if !amount.is_finite() || !(0.0..=1_000_000.0).contains(&amount) {
        return Err("Invalid USD rate".into());
    }
    Ok(Some(amount))
}

pub(super) fn parse(body: &str) -> Result<Vec<Row>, String> {
    if !body
        .lines()
        .take_while(|line| !line.starts_with("### "))
        .any(|line| line.trim() == "Prices per 1M tokens.")
    {
        return Err("Unrecognized official pricing units".into());
    }
    let mut section = None;
    let mut promotion = false;
    let mut headings = Vec::new();
    let mut rows = BTreeMap::new();
    let mut found = BTreeSet::new();
    for line in body.lines().map(str::trim) {
        if let Some(raw) = line.strip_prefix("### ") {
            let (label, effective) = dated(raw)?;
            promotion = label == "Ultrafast promotion pricing data";
            section = match label {
                "Standard pricing data" => Some(("standard", false, effective)),
                "Batch pricing data" => Some(("batch", false, effective)),
                "Flex pricing data" => Some(("flex", false, effective)),
                "Fast pricing data" | "Priority pricing data" => Some(("fast", false, effective)),
                "Ultrafast pricing data" | "Ultrafast promotion pricing data" => {
                    Some(("ultrafast", false, effective))
                }
                "Ultrafast list pricing data" => Some(("ultrafast", true, effective)),
                _ => None,
            };
            headings.clear();
            continue;
        }
        let Some((tier, scheduled, section_date)) = section else {
            continue;
        };
        let Some(line) = line
            .strip_prefix('|')
            .and_then(|line| line.strip_suffix('|'))
        else {
            continue;
        };
        let cells = line.split('|').map(str::trim).collect::<Vec<_>>();
        if cells.first() == Some(&"Model") {
            headings = cells;
            continue;
        }
        if cells
            .first()
            .is_some_and(|value| value.trim_matches(':').bytes().all(|c| c == b'-'))
        {
            continue;
        }
        if headings.len() != cells.len() {
            return Err("Incomplete official pricing row".into());
        }
        let (label, row_date) = dated(cells[0])?;
        let model = model_id(
            label
                .strip_suffix(" (<272K context length)")
                .unwrap_or(label)
                .trim_matches('`'),
        );
        if model.is_empty()
            || !model
                .bytes()
                .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || b"-._".contains(&c))
        {
            return Err("Invalid model in official pricing".into());
        }
        let effective = row_date
            .or(section_date)
            .or_else(|| scheduled.then(|| promotion_boundary(body, model)).flatten());
        let expires = promotion.then(|| promotion_boundary(body, model)).flatten();
        if scheduled && effective.is_none() {
            return Err("Missing Ultrafast list effective date".into());
        }
        let short = headings.contains(&"Short context input");
        if short && !body.contains("Long context: >272K input tokens.") {
            return Err("Unrecognized official context threshold".into());
        }
        for long in [false, true] {
            let prefix = if !short {
                ""
            } else if long {
                "Long context "
            } else {
                "Short context "
            };
            let get = |name: &str| -> Result<Option<f64>, String> {
                let name = if prefix.is_empty() {
                    match name {
                        "input" => "Input",
                        "cached input" => "Cached input",
                        "output" => "Output",
                        value => value,
                    }
                    .to_owned()
                } else {
                    format!("{prefix}{name}")
                };
                match headings.iter().position(|h| *h == name) {
                    Some(i) => rate(cells[i]),
                    None if matches!(name.as_str(), "30m write" | "12h write") => Ok(None),
                    None => Err("Missing official pricing column".into()),
                }
            };
            let rates = Rates {
                input: get("input")?,
                cached: get("cached input")?,
                output: get("output")?,
                write_30m: get("30m write")?,
                write_12h: get("12h write")?,
            };
            if rates.input.is_none() && rates.output.is_none() && rates.cached.is_none() {
                continue;
            }
            let key = Key {
                model: model.into(),
                tier: tier.into(),
                long,
            };
            if rows
                .insert((key, effective), (rates, expires))
                .is_some_and(|previous| previous != (rates, expires))
            {
                return Err("Conflicting official pricing rows".into());
            }
            found.insert(tier);
        }
    }
    if !["standard", "fast", "batch", "flex", "ultrafast"]
        .iter()
        .all(|tier| found.contains(tier))
    {
        return Err("Incomplete official pricing document".into());
    }
    Ok(rows
        .into_iter()
        .map(|((key, effective), (rates, expires))| Row {
            key,
            rates,
            effective,
            expires,
        })
        .collect())
}

pub(super) fn download() -> Result<Vec<Row>, String> {
    let text = crate::radar::read_https(&format!("{PRICE_URL}.md"), "text/markdown")?;
    parse(&text)
}
