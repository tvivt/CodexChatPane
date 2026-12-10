use rusqlite::Connection;
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    sync::{Arc, Mutex, OnceLock},
};

#[derive(Clone)]
struct Account {
    id: String,
    auth: Option<(u64, std::time::SystemTime)>,
    generation:u64,
}
static NEXT:std::sync::atomic::AtomicU64=std::sync::atomic::AtomicU64::new(1);

fn auth_stamp(home: &Path) -> Result<Option<(u64, std::time::SystemTime)>, String> {
    match std::fs::metadata(home.join("auth.json")) {
        Ok(m) => Ok(Some((m.len(), m.modified().map_err(|e| e.to_string())?))),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

fn accounts() -> &'static Mutex<HashMap<PathBuf, Account>> {
    static ACCOUNTS: OnceLock<Mutex<HashMap<PathBuf, Account>>> = OnceLock::new();
    ACCOUNTS.get_or_init(Default::default)
}

// Share only active work; later calls must check the current file signatures again.
pub(crate) fn share(key: String, work: impl FnOnce() -> Result<(), String>) -> Result<(), String> {
    type Task = Arc<OnceLock<Result<(), String>>>;
    static TASKS: OnceLock<Mutex<HashMap<String, Task>>> = OnceLock::new();
    let tasks = TASKS.get_or_init(Default::default);
    let task = tasks
        .lock()
        .map_err(|_| "读取任务锁已损坏")?
        .entry(key.clone())
        .or_default()
        .clone();
    let result = task.get_or_init(work).clone();
    let mut tasks = tasks.lock().map_err(|_| "读取任务锁已损坏")?;
    if tasks
        .get(&key)
        .is_some_and(|current| Arc::ptr_eq(current, &task))
    {
        tasks.remove(&key);
    }
    result
}

pub fn confirm(home: &Path, account: Option<&str>) -> Result<(), String> {
    let mut accounts = accounts().lock().map_err(|_| "账号状态锁已损坏")?;
    if let Some(account) = account.filter(|s| !s.is_empty()) {
        let auth=auth_stamp(home)?;
        if accounts.get(home).is_some_and(|old|old.id==account&&old.auth==auth){return Ok(());}
        accounts.insert(
            home.to_path_buf(),
            Account {
                id: account.into(),
                auth,
                generation:NEXT.fetch_add(1,std::sync::atomic::Ordering::Relaxed),
            },
        );
    } else {
        accounts.remove(home);
    }
    super::live_memory::clear(home);
    Ok(())
}

pub(crate) fn replace_data<T>(home:&Path,work:impl FnOnce()->Result<T,String>)->Result<T,String>{
    let mut accounts=accounts().lock().map_err(|_|"账号状态锁已损坏")?;
    let auth=auth_stamp(home)?;
    let result=work()?;
    let account=accounts.entry(home.into()).or_insert(Account{id:String::new(),auth,generation:0});
    account.generation=NEXT.fetch_add(1,std::sync::atomic::Ordering::Relaxed);
    super::live_memory::clear(home);
    Ok(result)
}

pub(crate) fn cache_identity(home:&Path)->Result<String,String>{
    let account=accounts().lock().map_err(|_|"账号状态锁已损坏")?.entry(home.into()).or_insert(Account{id:String::new(),auth:auth_stamp(home)?,generation:NEXT.fetch_add(1,std::sync::atomic::Ordering::Relaxed)}).clone();
    if account.id.is_empty(){Ok(format!("unconfirmed|{}|{:?}",account.generation,auth_stamp(home)?))}else{identity_for(home,&account)}
}

pub fn identity(home: &Path) -> Result<String, String> {
    let account = accounts()
        .lock()
        .map_err(|_| "账号状态锁已损坏")?
        .get(home)
        .cloned()
        .ok_or("尚未确认当前账号，消耗缓存暂不可用")?;
    identity_for(home,&account)
}

fn identity_for(home:&Path,account:&Account)->Result<String,String>{
    if account.id.is_empty(){return Err("尚未确认当前账号，消耗缓存暂不可用".into());}
    if account.auth != auth_stamp(home)? {
        return Err("登录资料已变化，等待重新确认当前账号".into());
    }
    let path = home.canonicalize().map_err(|e| e.to_string())?;
    let catalog = std::fs::metadata(home.join("state_5.sqlite"))
        .ok()
        .and_then(|m| m.created().ok());
    // Local cache identity is separate from the portable account partition on disk.
    Ok(format!(
        "{}|{catalog:?}|{:?}|{}|{}",
        path.display(),
        account.auth,
        account.generation,
        account.id
    ))
}

pub(crate) fn with_current<T>(home:&Path,expected:&str,work:impl FnOnce()->Result<T,String>)->Result<T,String>{
    let accounts=accounts().lock().map_err(|_|"账号状态锁已损坏")?;
    let account=accounts.get(home).ok_or("尚未确认当前账号")?;
    if identity_for(home,account)?!=expected{return Err("账号或日志来源已切换，请重新读取".into());}
    work()
}

pub(crate) fn account(home: &Path) -> Result<String, String> {
    identity(home)?;
    accounts()
        .lock()
        .map_err(|_| "账号状态锁已损坏")?
        .get(home)
        .map(|a| a.id.clone())
        .ok_or_else(|| "尚未确认当前账号".into())
}

pub(crate) fn database(home: &Path) -> Result<Connection, String> {
    let account=account(home)?;
    let db=crate::storage::db::open(home)?;
    crate::storage::scope::bind(&db,&account,&identity(home)?)?;
    Ok(db)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn concurrent_reads_share_success_and_error_but_later_reads_retry() {
        use std::sync::{
            atomic::{AtomicUsize, Ordering},
            Barrier,
        };
        for result in [Ok(()), Err("unreadable".to_string())] {
            let count = AtomicUsize::new(0);
            let ready = Barrier::new(5);
            std::thread::scope(|scope| {
                let handles: Vec<_> = (0..4)
                    .map(|_| {
                        scope.spawn(|| {
                            ready.wait();
                            share("test-concurrent".into(), || {
                                count.fetch_add(1, Ordering::SeqCst);
                                std::thread::sleep(std::time::Duration::from_millis(100));
                                result.clone()
                            })
                        })
                    })
                    .collect();
                ready.wait();
                for handle in handles {
                    assert_eq!(handle.join().unwrap(), result);
                }
            });
            assert_eq!(count.load(Ordering::SeqCst), 1);
            share("test-concurrent".into(), || {
                count.fetch_add(1, Ordering::SeqCst);
                Ok(())
            })
            .unwrap();
            assert_eq!(count.load(Ordering::SeqCst), 2);
        }
    }
    #[test]
    fn portable_requests_and_quota_evidence_survive_reopening() {
        let dir=tempfile::tempdir().unwrap();confirm(dir.path(),Some("account")).unwrap();
        let db=database(dir.path()).unwrap();
        db.execute_batch("INSERT INTO scoped_usage_requests VALUES('main','one',1,'{\"input\":10,\"cached\":5,\"output\":2}'); INSERT INTO quota_ack VALUES('123'); INSERT INTO quota_samples VALUES(1,1,1,'account','{}');").unwrap();
        drop(db);
        let db=database(dir.path()).unwrap();
        for table in ["scoped_usage_requests","quota_ack","quota_samples"] {assert_eq!(db.query_row(&format!("SELECT count(*) FROM {table}"),[],|r|r.get::<_,i64>(0)).unwrap(),1);}
    }

    #[test]
    fn imports_invalidate_both_confirmed_and_unconfirmed_inflight_results(){
        let dir=tempfile::tempdir().unwrap();let unconfirmed=cache_identity(dir.path()).unwrap();
        replace_data(dir.path(),||Ok(())).unwrap();assert_ne!(cache_identity(dir.path()).unwrap(),unconfirmed);assert!(identity(dir.path()).is_err());
        confirm(dir.path(),Some("a")).unwrap();let old=identity(dir.path()).unwrap();
        replace_data(dir.path(),||Ok(())).unwrap();assert!(with_current::<()>(dir.path(),&old,||panic!("stale write must not execute")).is_err());
    }

    #[test]
    fn copied_data_is_portable_and_does_not_contain_a_machine_lock() {
        let dir = tempfile::tempdir().unwrap();
        confirm(dir.path(), Some("account")).unwrap();
        let db = database(dir.path()).unwrap();
        db.execute("INSERT INTO scoped_usage_threads VALUES('one','','Title','','',NULL,NULL)",[]).unwrap();
        drop(db);
        crate::storage::db::checkpoint(dir.path()).unwrap();
        let other=tempfile::tempdir().unwrap();std::fs::create_dir_all(crate::storage::paths::data_dir(other.path())).unwrap();
        std::fs::copy(crate::storage::paths::db_path(dir.path()),crate::storage::paths::db_path(other.path())).unwrap();
        confirm(other.path(),Some("account")).unwrap();
        assert_eq!(database(other.path()).unwrap().query_row("SELECT count(*) FROM scoped_usage_threads",[],|r|r.get::<_,i64>(0)).unwrap(),1);
    }
    #[test]
    fn account_changes_isolate_rows_and_invalidate_local_generation() {
        let dir = tempfile::tempdir().unwrap();
        assert!(database(dir.path()).is_err());
        confirm(dir.path(), Some("a")).unwrap();
        database(dir.path())
            .unwrap()
            .execute(
                "INSERT INTO scoped_usage_threads VALUES('a','','A','','',NULL,NULL)",
                [],
            )
            .unwrap();
        let first = identity(dir.path()).unwrap();
        confirm(dir.path(), Some("b")).unwrap();
        assert_eq!(
            database(dir.path())
                .unwrap()
                .query_row("SELECT count(*) FROM scoped_usage_threads", [], |r| r
                    .get::<_, i64>(0))
                .unwrap(),
            0
        );
        std::fs::write(dir.path().join("auth.json"), "changed credentials").unwrap();
        assert!(
            identity(dir.path()).is_err(),
            "login changes pause reuse before the next quota query"
        );
        confirm(dir.path(), Some("a")).unwrap();
        assert!(identity(dir.path()).is_ok());
        confirm(dir.path(), None).unwrap();
        assert!(database(dir.path()).is_err());
        confirm(dir.path(), Some("a")).unwrap();
        assert_ne!(identity(dir.path()).unwrap(), first);
        assert_eq!(
            database(dir.path())
                .unwrap()
                .query_row("SELECT count(*) FROM scoped_usage_threads", [], |r| r
                    .get::<_, i64>(0))
                .unwrap(),
            1
        );
        std::fs::write(dir.path().join("state_5.sqlite"), "new source").unwrap();
        assert_ne!(identity(dir.path()).unwrap(), first);
        assert_eq!(
            database(dir.path())
                .unwrap()
                .query_row("SELECT count(*) FROM scoped_usage_threads", [], |r| r
                    .get::<_, i64>(0))
                .unwrap(),
            1
        );
    }
}
