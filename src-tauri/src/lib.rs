mod mcp;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {

    let mcp_state = std::sync::Arc::new(mcp::McpState::new());

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(mcp_state.clone())
        .setup(move |app| {
            let handle = app.handle().clone();
            let state = mcp_state.clone();
            std::thread::spawn(move || mcp::start_server(handle, state));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            mcp::mcp_port,
            mcp::mcp_respond,
            mcp::mcp_read_file,
            mcp::mcp_write_file
        ])
        .run(tauri::generate_context!())
        .expect("error while running PoE2 BD Planner");
}

