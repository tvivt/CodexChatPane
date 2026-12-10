use std::{cell::Cell, collections::HashMap, sync::{Mutex, OnceLock}, time::{Duration, Instant}};

thread_local! { static DEADLINE: Cell<Option<Instant>> = const { Cell::new(None) }; }
static LOGGER:OnceLock<crate::diagnostics::Logger>=OnceLock::new();
pub(crate) fn set_logger(logger:crate::diagnostics::Logger){let _=LOGGER.set(logger);}
pub(crate) fn check() -> Result<(), String> {
    if DEADLINE.with(|d|d.get().is_some_and(|at|Instant::now()>=at)) { Err("统计读取超时".into()) } else { Ok(()) }
}
struct Restore(Option<Instant>);
impl Drop for Restore {fn drop(&mut self){DEADLINE.with(|d|d.set(self.0));}}

#[derive(Default)]
struct Failure { attempts:u8, next:Option<Instant> }
fn failures()->&'static Mutex<HashMap<String,Failure>> {
    static ROWS:OnceLock<Mutex<HashMap<String,Failure>>>=OnceLock::new(); ROWS.get_or_init(Default::default)
}
pub(crate) fn retry(key:&str) { if let Ok(mut rows)=failures().lock(){rows.remove(key);} }
pub(crate) fn run<T>(key:String,seconds:u64,work:impl FnOnce()->Result<T,String>)->Result<T,String> {
    // Nested parsing shares the outer slot, deadline and failure policy.
    if DEADLINE.with(|d|d.get().is_some()){check()?;return work();}
    let _permit=super::live_memory::Permit::acquire()?;
    {
        let rows=failures().lock().map_err(|_|"统计重试锁已损坏")?;
        if rows.get(&key).is_some_and(|f|f.attempts>=3||f.next.is_some_and(|at|Instant::now()<at)) {
            return Err("统计读取等待重试，保留已有结果".into());
        }
    }
    let old=DEADLINE.with(|d|d.replace(Some(Instant::now()+Duration::from_secs(seconds))));
    let _restore=Restore(old);
    let result=work().and_then(|value|{check()?;Ok(value)});
    let mut rows=failures().lock().map_err(|_|"统计重试锁已损坏")?;
    if result.is_ok(){
        if let Some(previous)=rows.remove(&key){if let Some(logger)=LOGGER.get(){logger.info(format!("statistics recovered kind={} item={} failedAttempts={}",key.split('|').next().unwrap_or("unknown"),key.rsplit('|').next().unwrap_or("unknown"),previous.attempts));}}
    }else{
        let row=rows.entry(key.clone()).or_default(); row.attempts+=1;
        row.next=(row.attempts<3).then(||Instant::now()+Duration::from_secs(if row.attempts==1{600}else{1800}));
        if let Some(logger)=LOGGER.get(){logger.warn(format!("statistics failed kind={} item={} attempts={} retrySeconds={} error={}",key.split('|').next().unwrap_or("unknown"),key.rsplit('|').next().unwrap_or("unknown"),row.attempts,if row.attempts>=3{0}else if row.attempts==1{600}else{1800},result.as_ref().err().unwrap()));}
    }
    result
}

#[cfg(test)] mod tests {
    use super::*;
    #[test] fn deadline_exits_and_retry_does_not_restart_on_hover(){
        let key="test-timeout".to_string();
        assert!(run(key.clone(),0,check).is_err());
        let mut called=false;
        assert!(run(key.clone(),60,||{called=true;Ok(())}).is_err());assert!(!called);
        failures().lock().unwrap().remove(&key);
        assert!(run(key,60,check).is_ok());assert!(check().is_ok());
    }
}
