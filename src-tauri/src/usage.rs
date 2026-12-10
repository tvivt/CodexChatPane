pub mod context;
pub mod costs;
pub mod ledger;
pub(crate) mod pricing;
pub(crate) mod live_memory;
pub(crate) mod jobs;

use rusqlite::Connection;
use std::{
    path::Path,
    time::{SystemTime, UNIX_EPOCH},
};

pub(crate) fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as i64
}

fn database(home: &Path) -> Result<Connection, String> {
    crate::storage::db::open(home)
}
