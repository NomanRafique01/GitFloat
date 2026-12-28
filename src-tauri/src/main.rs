// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::io::{Read, Write};
use std::net::TcpStream;

fn run_askpass_client(port: &str, prompt: &str) -> i32 {
    let addr = format!("127.0.0.1:{port}");
    let Ok(mut stream) = TcpStream::connect(&addr) else {
        return 1;
    };
    let _ = stream.write_all(prompt.as_bytes());
    let _ = stream.write_all(b"\n");
    let _ = stream.flush();

    let mut response = String::new();
    if stream.read_to_string(&mut response).is_ok() {
        print!("{response}");
        0
    } else {
        1
    }
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.len() >= 3 && args[1] == "--askpass-client" {
        let port = &args[2];
        let prompt = args.get(3).map(String::as_str).unwrap_or("Password:");
        std::process::exit(run_askpass_client(port, prompt));
    }

    gitfloat::run();
}
