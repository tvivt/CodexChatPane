pub(crate) mod db;
#[cfg(test)]
mod migrate;
pub(crate) mod paths;
pub(crate) mod prefs;
pub(crate) mod scope;
pub(crate) mod transfer;
pub(crate) mod results;

#[cfg(test)]
pub(crate) fn warn(home: &std::path::Path, message: &str) {
    crate::diagnostics::Logger::new(
        paths::runtime_dir(home).join("logs/window-attach.log"),
        crate::diagnostics::Level::Info,
    )
    .warn(message);
}
