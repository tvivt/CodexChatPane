use std::{io::{Read, Write}, net::{TcpListener, TcpStream}, time::{Duration, Instant}};
use tauri::Emitter;

const LIMIT: usize = 1024 * 1024;

fn request(stream: &mut TcpStream, port: u16) -> Result<Vec<u8>, &'static str> {
    let mut bytes = Vec::new();
    let deadline=Instant::now()+Duration::from_secs(3);
    let mut byte = [0];
    while !bytes.ends_with(b"\r\n\r\n") {
        stream.set_read_timeout(Some(deadline.checked_duration_since(Instant::now()).filter(|v| !v.is_zero()).ok_or("Read timed out")?)).map_err(|_| "Timeout failed")?;
        if bytes.len() >= 8192 || stream.read(&mut byte).map_err(|_| "Read failed")? == 0 { return Err("Invalid headers"); }
        bytes.push(byte[0]);
    }
    let headers = std::str::from_utf8(&bytes).map_err(|_| "Invalid headers")?;
    let mut lines = headers.split("\r\n");
    if lines.next() != Some("POST /api/chat-tree HTTP/1.1") { return Err("Use POST /api/chat-tree"); }
    let mut length = None;
    let mut json = false;
    let mut host = false;
    for line in lines.filter(|line| !line.is_empty()) {
        let (key,value)=line.split_once(':').ok_or("Invalid header")?;
        let value=value.trim();
        match key.to_ascii_lowercase().as_str() {
            "host" => { if host || (value != format!("127.0.0.1:{port}") && value != format!("localhost:{port}")) {return Err("Invalid host");} host=true; }
            "origin" | "transfer-encoding" => return Err("Browser and chunked requests are not supported"),
            "content-length" => { if length.is_some() {return Err("Duplicate length");} length=Some(value.parse::<usize>().map_err(|_| "Invalid length")?); }
            "content-type" => json=value.split(';').next().is_some_and(|v| v.trim().eq_ignore_ascii_case("application/json")),
            _ => {}
        }
    }
    if !json || !host { return Err("Use application/json and a local Host"); }
    let length=length.filter(|n| *n<=LIMIT).ok_or("Missing or excessive length")?;
    let mut body=vec![0;length];
    stream.set_read_timeout(Some(deadline.checked_duration_since(Instant::now()).filter(|v| !v.is_zero()).ok_or("Read timed out")?)).map_err(|_| "Timeout failed")?;
    stream.read_exact(&mut body).map_err(|_| "Incomplete body")?;
    Ok(body)
}

pub(crate) fn start(app: tauri::AppHandle, port:u16) -> std::io::Result<()> {
    let listener=TcpListener::bind(("127.0.0.1",port))?;
    std::thread::spawn(move || {
        for mut stream in listener.incoming().flatten() {
            let _=stream.set_read_timeout(Some(Duration::from_secs(3)));
            let _=stream.set_write_timeout(Some(Duration::from_secs(3)));
            let (status,reply)=match request(&mut stream,port) {
                Ok(body) => {
                    let (ok,reply)=crate::chat_tree::dispatch(&body);
                    let action=serde_json::from_slice::<serde_json::Value>(&body).ok();
                    if ok && action.as_ref().and_then(|v|v["action"].as_str())!=Some("chat.tree") {
                        let _=app.emit("pane-chat-tree-changed", ());
                    }
                    ("200 OK",reply.to_string())
                }
                Err(error) => ("400 Bad Request",serde_json::json!({"ok":false,"error":error}).to_string()),
            };
            let _=write!(stream,"HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{reply}",reply.len());
        }
    });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn parse(headers:&str,body:&[u8])->Result<Vec<u8>, &'static str> {
        let listener=TcpListener::bind("127.0.0.1:0").unwrap();
        let mut client=TcpStream::connect(listener.local_addr().unwrap()).unwrap();
        client.write_all(headers.as_bytes()).unwrap();client.write_all(body).unwrap();
        client.shutdown(std::net::Shutdown::Write).unwrap();
        let (mut server,_)=listener.accept().unwrap();
        request(&mut server,18990)
    }
    #[test]
    fn accepts_json_and_rejects_browser_hosts_and_excessive_bodies() {
        let header="POST /api/chat-tree HTTP/1.1\r\nHost: 127.0.0.1:18990\r\nContent-Type: application/json\r\nContent-Length: 2\r\n";
        assert_eq!(parse(&format!("{header}\r\n"),b"{}").unwrap(),b"{}");
        assert!(parse(&format!("{header}Origin: http://example.com\r\n\r\n"),b"{}").is_err());
        assert!(parse(&format!("{}\r\n",header.replace("127.0.0.1:18990","example.com")),b"{}").is_err());
        assert!(parse(&format!("{}\r\n",header.replace("Length: 2","Length: 1048577")),b"").is_err());
        assert!(parse(&format!("{header}Content-Length: 2\r\n\r\n"),b"{}").is_err());
    }
}
