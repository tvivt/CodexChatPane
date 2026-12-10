use super::{
    baseline, model_id, official, tier_id, valid_usage, zero_policy, Key, Rates, BASE_MODELS,
    PRICE_DATE, ULTRAFAST_LIST_PRICE_START_MS,
};
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, HashMap},
    path::{Path, PathBuf},
    sync::{Arc, Mutex, OnceLock},
    time::Duration,
};

const DAY: i64 = 86_400_000;

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
enum Basis {
    BuiltIn,
    Official,
    Observed,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
struct Version {
    at: i64,
    rates: Rates,
    basis: Basis,
    #[serde(default)]
    first_observed_at: Option<i64>,
}

// JSON keeps keys as rows on disk. Lookups only visit one model/tier/context timeline.
#[derive(Debug)]
pub(crate) struct Book(BTreeMap<Key, Vec<Version>>);

impl Default for Book {
    fn default() -> Self {
        let mut rows = BTreeMap::new();
        for &(model, base) in BASE_MODELS {
            for tier in ["standard", "batch", "flex", "fast", "ultrafast"] {
                for long in [false, true] {
                    let Some(rates) = baseline(model, tier, long, i64::MIN, base) else {
                        continue;
                    };
                    let mut versions = vec![Version {
                        at: i64::MIN,
                        rates,
                        basis: Basis::BuiltIn,
                        first_observed_at: None,
                    }];
                    let at = ULTRAFAST_LIST_PRICE_START_MS;
                    if let Some(list) =
                        baseline(model, tier, long, at, base).filter(|list| *list != rates)
                    {
                        versions.push(Version {
                            at,
                            rates: list,
                            basis: Basis::Official,
                            first_observed_at: None,
                        });
                    }
                    rows.insert(
                        Key {
                            model: model.into(),
                            tier: tier.into(),
                            long,
                        },
                        versions,
                    );
                }
            }
        }
        Self(rows)
    }
}

impl Book {
    fn version(&self, key: &Key, at: i64) -> Option<Version> {
        self.0.get(key)?.iter().rev().find(|v| v.at <= at).copied()
    }

    fn rates(&self, key: &Key, at: Option<i64>) -> Option<Rates> {
        match at {
            Some(at) => self.version(key, at).map(|v| v.rates),
            // With no settlement time, only an unchanged, known baseline can be attributed.
            None => match self.0.get(key)?.as_slice() {
                [v] if v.basis == Basis::BuiltIn => Some(v.rates),
                _ => None,
            },
        }
    }

    pub(crate) fn estimate(
        &self,
        model: Option<&str>,
        tier: Option<&str>,
        input: u64,
        cached: u64,
        output: u64,
        writes: Option<u64>,
        at: Option<i64>,
        deps: &mut Dependencies,
    ) -> Option<f64> {
        if !valid_usage(input, cached, writes) {
            return None;
        }
        if zero_policy(model) || (input == 0 && output == 0) {
            return Some(0.0);
        }
        let key = Key {
            model: model_id(model?).into(),
            tier: tier_id(tier).into(),
            long: input > 272_000,
        };
        let rates = self.rates(&key, at);
        let multiplier = match key.tier.as_str() {
            "fast" => 2.0,
            "ultrafast" => 6.0,
            _ => 0.0,
        };
        let fallback = (rates.is_none() && multiplier > 0.0 && (at.is_some() || !self.0.contains_key(&key))).then(|| Key {
            tier: "standard".into(), ..key.clone()
        });
        let cost = rates.and_then(|r| r.cost(input, cached, output, writes)).or_else(|| {
            fallback.as_ref().and_then(|standard| {
                self.rates(standard, at).and_then(|r| r.cost(input, cached, output, writes)).map(|cost| cost * multiplier)
            })
        });
        deps.missing |= (rates.is_none() || cost.is_none())
            && at.is_some_and(|at| at > 0)
            && matches!(
                key.tier.as_str(),
                "standard" | "fast" | "ultrafast" | "batch" | "flex"
            )
            && self
                .0
                .get(&key)
                .is_none_or(|versions| versions.first().is_none_or(|v| v.at <= at.unwrap()));
        deps.track(key, at);
        if let Some(standard) = fallback { deps.track(standard, at); }
        cost
    }

    fn apply(&mut self, rows: Vec<official::Row>, observed: i64) -> bool {
        let mut changed = false;
        for row in rows {
            if zero_policy(Some(&row.key.model)) {
                continue;
            }
            if row.expires.is_some_and(|end| observed >= end) {
                continue;
            }
            let at = row.effective.unwrap_or(observed);
            let basis = if row.effective.is_some() {
                Basis::Official
            } else {
                Basis::Observed
            };
            let mut versions = self.0.get(&row.key).cloned().unwrap_or_default();
            let mut first_observed_at = (basis == Basis::Observed).then_some(observed);
            if basis == Basis::Observed {
                if self.rates(&row.key, Some(at)) == Some(row.rates) {
                    continue;
                }
            } else {
                // An official date can move an adjacent observation, never cross another change.
                let adjacent = match versions.binary_search_by_key(&at, |v| v.at) {
                    Ok(i) => [Some(i), None],
                    Err(i) => [i.checked_sub(1), Some(i)],
                };
                if let Some(i) = adjacent.into_iter().flatten().find(|&i| {
                    versions
                        .get(i)
                        .is_some_and(|v| v.rates == row.rates && v.basis == Basis::Observed)
                }) {
                    let inferred = versions.remove(i);
                    first_observed_at = inferred.first_observed_at.or(Some(inferred.at));
                }
            }
            let replacement = Version {
                at,
                rates: row.rates,
                basis,
                first_observed_at,
            };
            match versions.binary_search_by_key(&at, |v| v.at) {
                Ok(i) if versions[i].rates == row.rates && versions[i].basis == basis => {}
                Ok(i) => versions[i] = replacement,
                Err(i) => versions.insert(i, replacement),
            }
            if self.0.get(&row.key) != Some(&versions) {
                self.0.insert(row.key, versions);
                changed = true;
            }
        }
        changed
    }
}

#[derive(Default, Clone, Debug, Serialize, Deserialize)]
pub(crate) struct Dependencies {
    #[serde(with = "scopes")]
    spans: BTreeMap<Key, Span>,
    missing: bool,
}

#[derive(Default, Clone, Debug, Serialize, Deserialize)]
struct Span {
    dated: Option<(i64, i64)>,
    undated: bool,
}

mod scopes {
    use super::*;
    pub(super) fn serialize<S: serde::Serializer>(
        map: &BTreeMap<Key, Span>,
        s: S,
    ) -> Result<S::Ok, S::Error> {
        s.collect_seq(map)
    }
    pub(super) fn deserialize<'de, D: serde::Deserializer<'de>>(
        d: D,
    ) -> Result<BTreeMap<Key, Span>, D::Error> {
        Ok(Vec::<(Key, Span)>::deserialize(d)?.into_iter().collect())
    }
}

impl Dependencies {
    fn track(&mut self, key: Key, at: Option<i64>) {
        let span = self.spans.entry(key).or_default();
        if let Some(at) = at {
            span.dated = Some(
                span.dated
                    .map_or((at, at), |(min, max)| (min.min(at), max.max(at))),
            );
        } else {
            span.undated = true;
        }
    }

    pub(crate) fn stamp(&self, book: &Book) -> String {
        // Store the actual scoped boundaries, without a process-dependent hash or global version.
        let mut values = Vec::new();
        for (key, span) in &self.spans {
            let mut versions = Vec::new();
            if let Some((from, to)) = span.dated {
                versions.push((from, book.version(key, from)));
                versions.extend(
                    book.0
                        .get(key)
                        .into_iter()
                        .flatten()
                        .filter(|v| from < v.at && v.at <= to)
                        .map(|v| (v.at, Some(*v))),
                );
            }
            values.push((span.undated.then(|| book.rates(key, None)), versions));
        }
        serde_json::to_string(&values).expect("priced rates are finite")
    }

    pub(crate) fn date(&self, book: &Book) -> String {
        let newest = self
            .spans
            .iter()
            .filter_map(|(key, span)| book.version(key, span.dated?.1))
            .filter(|v| v.basis != Basis::BuiltIn)
            .map(|v| v.at)
            .max();
        newest
            .and_then(|at| time::OffsetDateTime::from_unix_timestamp(at.div_euclid(1000)).ok())
            .map(|date| date.date().to_string())
            .unwrap_or_else(|| PRICE_DATE.into())
    }

    pub(crate) fn observed(&self, book: &Book) -> bool {
        self.spans.iter().any(|(key, span)| {
            span.dated.is_some_and(|(min, max)| {
                book.version(key, min)
                    .is_some_and(|v| v.basis == Basis::Observed)
                    || book
                        .0
                        .get(key)
                        .into_iter()
                        .flatten()
                        .any(|v| min < v.at && v.at <= max && v.basis == Basis::Observed)
            })
        })
    }

    pub(crate) fn check_missing(&self, home: &Path) {
        if self.missing {
            check(home);
        }
    }
}

#[derive(Default)]
struct State {
    book: Arc<Book>,
    attempted: Option<i64>,
    in_flight: bool,
}

fn state() -> &'static Mutex<HashMap<PathBuf, State>> {
    static STATE: OnceLock<Mutex<HashMap<PathBuf, State>>> = OnceLock::new();
    STATE.get_or_init(Default::default)
}

fn listener() -> &'static OnceLock<Box<dyn Fn() + Send + Sync>> {
    static LISTENER: OnceLock<Box<dyn Fn() + Send + Sync>> = OnceLock::new();
    &LISTENER
}

fn read(home: &Path) -> Option<State> {
    let db = crate::storage::db::open(home).ok()?;
    let (body, attempted): (String, Option<i64>) = db
        .query_row(
            "SELECT history,attempted FROM price_history WHERE id=1",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .ok()?;
    let rows = serde_json::from_str::<Vec<(Key, Vec<Version>)>>(&body).ok()?;
    Some(State {
        book: Arc::new(Book(rows.into_iter().collect())),
        attempted,
        in_flight: false,
    })
}

fn save(home: &Path, book: &Book, attempted: i64) -> Result<(), String> {
    let db = crate::storage::db::open(home)?;
    db.execute_batch("CREATE TABLE IF NOT EXISTS price_history(id INTEGER PRIMARY KEY,history TEXT NOT NULL,attempted INTEGER)")
        .map_err(|e| e.to_string())?;
    let body =
        serde_json::to_string(&book.0.iter().collect::<Vec<_>>()).map_err(|e| e.to_string())?;
    db.execute(
        "INSERT OR REPLACE INTO price_history VALUES(1,?1,?2)",
        (&body, attempted),
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub(crate) fn book(home: &Path) -> Arc<Book> {
    state()
        .lock()
        .unwrap()
        .entry(home.into())
        .or_insert_with(|| read(home).unwrap_or_default())
        .book
        .clone()
}

pub(crate) fn invalidate(home:&Path){if let Ok(mut state)=state().lock(){state.remove(home);}}

impl State {
    fn begin(&mut self, now: i64) -> bool {
        if self.in_flight || self.attempted.is_some_and(|at| at <= now && now - at < DAY) {
            return false;
        }
        self.in_flight = true;
        true
    }
}

fn check(home: &Path) {
    let Some(changed_prices) = listener().get() else {
        return;
    };
    let home = home.to_owned();
    if !state()
        .lock()
        .unwrap()
        .entry(home.clone())
        .or_insert_with(|| read(&home).unwrap_or_default())
        .begin(crate::usage::now())
    {
        return;
    }
    std::thread::spawn(move || {
        let old = book(&home);
        let observed;
        let mut next = Book(old.0.clone());
        let changed = match official::download() {
            Ok(rows) => {
                observed = crate::usage::now();
                next.apply(rows, observed)
            }
            Err(_) => {
                observed = crate::usage::now();
                false
            }
        };
        let persisted = save(&home, &next, observed).is_ok();
        {
            let mut states = state().lock().unwrap();
            let current = states.get_mut(&home).unwrap();
            current.in_flight = false;
            current.attempted = Some(observed);
            if changed && persisted {
                current.book = Arc::new(next);
            }
        }
        if changed && persisted {
            changed_prices();
        }
    });
}

pub(crate) fn start(changed: impl Fn() + Send + Sync + 'static) {
    if listener().set(Box::new(changed)).is_err() {
        return;
    }
    std::thread::spawn(|| {
        loop {
            if let Ok(home) = crate::source::codex_home() {
                check(&home);
            }
            // Wall time is checked after sleep/resume. I/O only runs when due.
            std::thread::sleep(Duration::from_secs(30));
        }
    });
}

#[cfg(test)]
pub(crate) fn apply_test_prices(home: &Path, body: &str, at: i64) -> bool {
    let original = book(home);
    let mut next = Book(original.0.clone());
    let changed = next.apply(official::parse(body).unwrap(), at);
    state().lock().unwrap().get_mut(home).unwrap().book = Arc::new(next);
    changed
}

#[cfg(test)]
mod tests;
