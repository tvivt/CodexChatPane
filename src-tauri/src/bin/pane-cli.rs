use std::io::{self, Read};

fn main() {
    let mut input = Vec::new();
    let max = 1024 * 1024;
    let _ = io::stdin().take(max + 1).read_to_end(&mut input);
    if input.len() > max as usize {
        input.clear();
    }
    let (success, reply) = codex_chat_pane_lib::chat_tree::dispatch(&input);
    println!("{reply}");
    if !success {
        std::process::exit(1);
    }
}
