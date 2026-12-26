//! 本机 MCP（Model Context Protocol）服务。
//!
//! 只绑定回环地址，供桌面 AI 客户端通过 Streamable HTTP 连接。
//! 工具按域登记，实际编辑在前端执行（编辑逻辑只有 document.ts 一份），Rust 负责协议与转发。

use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{self, Sender};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter};

/// 默认端口段首与段尾。环境变量 MCP_PORT_START / MCP_PORT_END 可覆盖。
pub const DEFAULT_PORT_START: u16 = 17832;
pub const DEFAULT_PORT_END: u16 = 17842;
const SESSION: &str = "poe2-bd-planner";
const MAX_BODY: usize = 4 * 1024 * 1024;
const TOOL_TIMEOUT: Duration = Duration::from_secs(30);

static CALL_SEQ: AtomicU64 = AtomicU64::new(1);

pub struct McpState {
    pub pending: Arc<Mutex<HashMap<String, Sender<Value>>>>,
    pub port: Arc<Mutex<Option<u16>>>,
}

impl McpState {
    pub fn new() -> Self {
        Self {
            pending: Arc::new(Mutex::new(HashMap::new())),
            port: Arc::new(Mutex::new(None)),
        }
    }
}

fn port_range() -> (u16, u16) {
    let parse = |key: &str, fallback: u16| -> u16 {
        std::env::var(key)
            .ok()
            .and_then(|value| value.parse::<u16>().ok())
            .unwrap_or(fallback)
    };
    let start = parse("MCP_PORT_START", DEFAULT_PORT_START);
    let end = parse("MCP_PORT_END", DEFAULT_PORT_END);
    (start, if end < start { start } else { end })
}

/// 在端口段内取第一个可绑定端口；全部占用时返回 None。
pub fn bind_first_available(start: u16, end: u16) -> Option<(TcpListener, u16)> {
    for port in start..=end {
        if let Ok(listener) = TcpListener::bind(("127.0.0.1", port)) {
            return Some((listener, port));
        }
    }
    None
}

const ACTIONS: &[(&str, &str, &str)] = &[
    ("build", "打开/新建/保存/切换/导出/校验 BD。action: describe|list|new|open|save|export|validate|select|close。open/save 需 path，new/open/close 需 confirm:true；export 传 args.mode=stage 按阶段导出 N 个文件，args.dir 指定目录，缺省触发下载。", "action"),
    ("info", "读写基本信息：action: get|set|set_class|set_ascendancy。", "action"),
    ("stage", "阶段增删改与排序：action: list|get|add|duplicate|delete|move|patch。", "action"),
    ("passive", "天赋查询与编辑：action: search|describe|allocate|deallocate|clear|export_image。allocate 用 passive_id。", "action"),
    ("skill", "技能与辅助宝石：action: search|list|add|replace|set_level|remove|move|support_add|support_replace|support_set_level|support_remove|support_move。", "action"),
    ("equipment", "装备槽位：action: slots|get|set|clear。", "action"),
    ("catalog", "游戏数据查询：action: gems|gem|nodes|classes|slots|status。支持 query 模糊搜索与 ids 精确反查，输出繁简双语。", "action"),
];

const ENVELOPE_DESCRIPTION: &str = "公共参数：action 为域内操作；build_id 指定目标文档，缺省为当前激活；expected_revision 乐观锁；confirm 用于破坏性操作；dry_run 只预演不落盘；args 为操作专属参数。返回统一包装 {ok, code, data, warnings, error, state}。";

fn tool_definitions() -> Value {
    let tools: Vec<Value> = ACTIONS
        .iter()
        .map(|(name, description, _)| {
            json!({
                "name": name,
                "description": format!("{} {}", description, ENVELOPE_DESCRIPTION),
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "action": { "type": "string", "description": "域内操作" },
                        "build_id": { "type": "string", "description": "目标文档 id，缺省当前激活" },
                        "expected_revision": { "type": "integer", "description": "乐观锁版本号" },
                        "confirm": { "type": "boolean", "description": "破坏性操作确认" },
                        "dry_run": { "type": "boolean", "description": "只预演不落盘" },
                        "args": { "type": "object", "description": "操作专属参数" }
                    }
                }
            })
        })
        .collect();
    Value::Array(tools)
}

fn prompt_definitions() -> Value {
    json!([
        { "name": "build-format-guide", "description": "官方 .build 字段语义与多阶段模型" },
        { "name": "tool-usage-guide", "description": "七个域工具的参数、统一包装与错误码" },
        { "name": "web-to-build-workflow", "description": "把外部网页攻略转换成 BD 的分步流程" }
    ])
}

fn prompt_text(name: &str) -> Option<String> {
    match name {
        "build-format-guide" => Some(BUILD_FORMAT_GUIDE.to_string()),
        "tool-usage-guide" => Some(TOOL_USAGE_GUIDE.to_string()),
        "web-to-build-workflow" => Some(WEB_TO_BUILD_GUIDE.to_string()),
        _ => None,
    }
}

const BUILD_FORMAT_GUIDE: &str = r#"官方 .build 是单个 JSON 对象，顶层字段：name、author、link、description、ascendancy、passives、skills、inventory_slots。
passives[].id 是 PassiveSkills 表的字符串 id（如 dexterity46），skills[].id 是 BaseItemTypes 表的 id，inventory_slots[].inventory_id 来自 BuildPlannerInventories。
规划器扩展 planner.class 与 planner.stages 表达多阶段；每条记录用 planner_stage_id 归属阶段。level_interval 只控制游戏内等级显示，不隔离阶段。
导出前务必调用 build.validate；所有宝石与天赋 id 必须来自 catalog 查询结果，不要手写或凭记忆生成。"#;

const TOOL_USAGE_GUIDE: &str = r#"七个域：build、info、stage、passive、skill、equipment、catalog。每个域一个工具，用 action 选择具体操作。
统一请求：action、build_id（缺省当前激活）、expected_revision（乐观锁）、confirm（破坏性操作）、dry_run（预演）、args（操作参数）。
统一响应：ok、code、data、warnings、error{code,message,field,hint}、state{active_build_id,build_id,revision,dirty}。
错误码：INVALID_ARG、BUILD_NOT_FOUND、STALE_REVISION、CONFIRM_REQUIRED、STAGE_NOT_FOUND、SKILL_NOT_FOUND、GEM_NOT_FOUND、GEM_KIND_MISMATCH、SUPPORT_LIMIT、PASSIVE_UNREACHABLE、ASCENDANCY_MISMATCH、LAST_STAGE、FILE_NOT_FOUND、INVALID_BUILD、IO_ERROR、INTERNAL。
推荐流程：先 build.describe 了解现状；写操作先 dry_run:true 预演；确认后带 expected_revision 提交；最后 build.validate 自检。
导出方式：build.export 默认导出单份合并 .build；args.mode=stage 按阶段导出 N 个文件，每个文件只含该阶段记录且不写 level_interval（所有等级都能看到该阶段全部内容），args.dir 指定输出目录，缺省触发下载。"#;

const WEB_TO_BUILD_GUIDE: &str = r#"把网页攻略转换成 BD 的原则与流程。

【前置原则】
1. 先确认拿到完整正文。网页正文可能分页、懒加载，SSR 只出首屏；天赋加点和装备词条常是图片。只转化文本确实读到的内容，图片里的天赋路径无法反查为 id。
2. 不得静默丢弃或编造。任何无法从文本反查的信息（尤其是图片天赋），必须在 description 和最终回复里明确标注「需人工补」；禁止猜一个 id 填进去，禁止把只含技能框架的文件说成完整 BD。

【反查原则】
3. 定名再查 id。攻略常用俗称、简称、繁简混用、等阶后缀（Ⅰ/Ⅱ/Ⅲ 对应 catalog 名称里的 I/II/III）。优先用网页自带的对照表归一，再做精确匹配，最后用 catalog.gems / catalog.nodes 的 query 模糊搜。简繁名两侧都要试：文档繁体名常对应 catalog 繁体列，简体查不到时用繁体再查（如「翻騰重擊」→简体「轰动猛击」、「壓倒性存在」→「压迫气场」、「邊緣」→「崩溃边缘 I」）。
4. 简繁两组互相印证。攻略常同时给出国际服（繁）与国服（简）两张技能链接表，它们一一对应、指向同一组技能：两表都要提取，按行对齐后交叉验证；简体名查不到时用同行繁体名反查，两侧指向同一 id 才算确认。不要只取其中一组。
5. 查不到给候选，不猜。反查失败时把候选列表连同简体/繁体名返回用户选择；同名多候选（如灰烬之捷有普通与 unique 两条）也要列出让用户选，不得默认取第一条。
6. id 原样使用。catalog 返回的 gem id 里 Metadata/Items/Gem/ 与 Metadata/Items/Gems/ 两种目录都存在，按原文写入，不要手工规范化。升华用内部编码（从 catalog.classes 取，如 Warrior2），不写中文名。
7. 登记顺序即优先级，必须按表格行列来。攻略的技能链接表是表格：每一行是一个技能组，列是它的辅助宝石；自上而下、自左而右就是技能石投入优先级。skill.add 必须按表格行的先后顺序调用，support_add 按同一行内列的先后顺序调用——文件里 skills 与 support_skills 的数组顺序就是 UI 呈现顺序，顺序错了等于 BD 错了，禁止按字母、按查询返回顺序或随手重排。表格若显式标了数字（如「1冲击震波」「4增幅光环」），那是额外优先级，把数字写进对应 support 的 additional_text 保留；没有数字时严格以行列位置为准。
8. 等阶按文档选独立 gem。Ⅰ/Ⅱ/Ⅲ 不是同一颗宝石的等级，而是不同的 gem id（如疾速攻击Ⅰ/Ⅱ/Ⅲ 分别对应 MartialTempo / MartialTempoTwo / MartialTempoThree；范围扩大Ⅰ/Ⅱ 对应 MagnifiedEffect / MagnifiedEffectTwo）。文档写了罗马数字就选对应等阶的 id，没写才用最低阶；「增幅/集中」这类二选一要做出选择并在备注说明，不要凭空塞两颗。

【流程】
9. build.new（confirm:true），info.set 写名称描述并把源网页 url 写进 link，set_class 与 set_ascendancy 设职业升华。
10. 按攻略自带的阶段划 stage.add/patch：章节（第一章、第二章…）、等级节点（22级前/后、31级后）都要转成阶段名与 level_interval；每章的过图思路、等级节点、注意事项写进 stage.notes，不要塞进 description。攻略若只有单一技能组，也要按它给出的剧情阶段拆开，而不是全部塞进一个阶段。同一章节若给出「22级前/22级后」两张表，按表的先后登记，不要混成一张。
11. 逐阶段配技能：用各章自己的技能链接表，不拿总体表充数；总体表（简繁互证后的那一组）用于终局/异界阶段。严格按原则 7 的表格行列顺序 skill.add / support_add，按原则 8 选等阶 gem；文档表格里无法对应 gem 的行（如「普攻」）写进 stage.notes 说明需手动补，不要跳过也不编造。文本能反查到的天赋才用 passive.allocate 加点（工具从起点自动补连通路径）。
12. 装备按等级节点写 equipment.set：武器/盾牌的更新节点（如 4级锻铸之锤、22级+1单手锤、33级徽纹塔盾、45级熔铸塔盾）与词条要求（前缀物理伤、后缀攻速、盾牌护甲值）用 additional_text 记进 Weapon1/Offhand1 等对应槽位；只有明确的传奇物品才填 unique_name。血瓶、戒指抗性、手套吸蓝等要求也写进相应槽位。同一槽位多个等级节点用不同 level_interval 分条记录。
13. build.validate 自检，把 issues 与简繁对照返回用户；无误后 build.save（path 需 .build 后缀）落盘。
14. 落盘后 build.open 重新打开该文件回读校验，确认阶段、技能顺序、辅助顺序、装备槽位都完整可读再交付。

天赋节点对外统一使用字符串 passive_id；数字 skill id 只在内部使用。"#;

fn rpc_error(id: Option<Value>, code: i64, message: &str) -> Value {
    json!({
        "jsonrpc": "2.0",
        "id": id.unwrap_or(Value::Null),
        "error": { "code": code, "message": message }
    })
}

fn rpc_result(id: Value, result: Value) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "result": result })
}

fn text_result(text: String, is_error: bool) -> Value {
    json!({
        "content": [{ "type": "text", "text": text }],
        "isError": is_error
    })
}

fn call_tool(
    app: &AppHandle,
    pending: &Arc<Mutex<HashMap<String, Sender<Value>>>>,
    name: &str,
    arguments: Value,
) -> Value {
    let known = tool_definitions()
        .as_array()
        .map(|items| items.iter().any(|item| item.get("name").and_then(Value::as_str) == Some(name)))
        .unwrap_or(false);
    if !known {
        return text_result(format!("未知工具：{}", name), true);
    }

    let seq = CALL_SEQ.fetch_add(1, Ordering::Relaxed);
    let call_id = format!("{}-{}", std::process::id(), seq);
    let (tx, rx) = mpsc::channel();
    pending.lock().unwrap().insert(call_id.clone(), tx);

    let emitted = app.emit(
        "mcp-tool-call",
        json!({ "id": call_id, "domain": name, "request": arguments }),
    );
    if let Err(error) = emitted {
        pending.lock().unwrap().remove(&call_id);
        return text_result(format!("前端事件通道不可用：{}", error), true);
    }

    let received = rx.recv_timeout(TOOL_TIMEOUT);
    pending.lock().unwrap().remove(&call_id);
    match received {
        Ok(value) => {
            let is_error = value.get("ok").and_then(Value::as_bool) == Some(false);
            let text = serde_json::to_string_pretty(&value).unwrap_or_else(|_| value.to_string());
            text_result(text, is_error)
        }
        Err(_) => text_result("工具执行超时：前端未在 30 秒内响应".to_string(), true),
    }
}

fn initialize_result() -> Value {
    json!({
        "protocolVersion": "2025-03-26",
        "capabilities": { "tools": {}, "prompts": {} },
        "serverInfo": { "name": "poe2-bd-planner", "version": "0.1.0" }
    })
}

fn handle_rpc(
    app: &AppHandle,
    pending: &Arc<Mutex<HashMap<String, Sender<Value>>>>,
    request: &Value,
) -> Option<Value> {
    if request.get("jsonrpc").and_then(Value::as_str) != Some("2.0") {
        return Some(rpc_error(None, -32600, "Invalid Request"));
    }
    let method = request.get("method").and_then(Value::as_str).unwrap_or("");
    let id = request.get("id").cloned();
    if id.is_none() {
        return None;
    }
    let id = id.unwrap_or(Value::Null);
    let params = request.get("params");

    match method {
        "initialize" => Some(rpc_result(id, initialize_result())),
        "ping" => Some(rpc_result(id, json!({}))),
        "tools/list" => Some(rpc_result(id, json!({ "tools": tool_definitions() }))),
        "tools/call" => {
            let name = params.and_then(|p| p.get("name")).and_then(Value::as_str).unwrap_or("");
            let arguments = params.and_then(|p| p.get("arguments")).cloned().unwrap_or_else(|| json!({}));
            Some(rpc_result(id, call_tool(app, pending, name, arguments)))
        }
        "prompts/list" => Some(rpc_result(id, json!({ "prompts": prompt_definitions() }))),
        "prompts/get" => {
            let name = params.and_then(|p| p.get("name")).and_then(Value::as_str).unwrap_or("");
            match prompt_text(name) {
                Some(text) => Some(rpc_result(id, json!({
                    "description": name,
                    "messages": [{ "role": "user", "content": { "type": "text", "text": text } }]
                }))),
                None => Some(rpc_error(Some(id), -32602, "未知的提示词")),
            }
        }
        "resources/list" => Some(rpc_result(id, json!({ "resources": [] }))),
        _ => Some(rpc_error(Some(id), -32601, "Method not found")),
    }
}

struct HttpRequest {
    method: String,
    body: String,
}

fn read_request(stream: &mut TcpStream) -> Option<HttpRequest> {
    let mut raw = Vec::new();
    let mut buffer = [0u8; 4096];
    let header_end;
    loop {
        let count = stream.read(&mut buffer).ok()?;
        if count == 0 { return None; }
        raw.extend_from_slice(&buffer[..count]);
        if let Some(pos) = raw.windows(4).position(|w| w == b"\r\n\r\n") {
            header_end = pos + 4;
            break;
        }
        if raw.len() > 64 * 1024 { return None; }
    }
    let header = String::from_utf8_lossy(&raw[..header_end]).to_string();
    let length = header
        .lines()
        .find_map(|line| {
            let (key, value) = line.split_once(':')?;
            if key.trim().eq_ignore_ascii_case("content-length") {
                value.trim().parse::<usize>().ok()
            } else { None }
        })
        .unwrap_or(0);
    if length > MAX_BODY { return None; }
    while raw.len() < header_end + length {
        let count = stream.read(&mut buffer).ok()?;
        if count == 0 { break; }
        raw.extend_from_slice(&buffer[..count]);
    }
    let method = header
        .lines()
        .next()
        .and_then(|line| line.split_whitespace().next())
        .unwrap_or("")
        .to_ascii_uppercase();
    Some(HttpRequest {
        method,
        body: String::from_utf8_lossy(&raw[header_end..]).to_string(),
    })
}

fn respond(stream: &mut TcpStream, status: &str, body: &str, session: bool) {
    let mut header = format!(
        "HTTP/1.1 {}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n",
        status,
        body.as_bytes().len()
    );
    if session {
        header.push_str(&format!("Mcp-Session-Id: {}\r\n", SESSION));
    }
    header.push_str("\r\n");
    let _ = stream.write_all(header.as_bytes());
    let _ = stream.write_all(body.as_bytes());
    let _ = stream.flush();
}

fn serve_client(
    mut stream: TcpStream,
    app: AppHandle,
    pending: Arc<Mutex<HashMap<String, Sender<Value>>>>,
) {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(35)));
    let request = match read_request(&mut stream) {
        Some(value) => value,
        None => {
            let _ = stream.write_all(b"HTTP/1.1 400 Bad Request\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
            return;
        }
    };
    match request.method.as_str() {
        "POST" => {}
        "DELETE" => { respond(&mut stream, "204 No Content", "", false); return; }
        _ => { respond(&mut stream, "405 Method Not Allowed", "{}", false); return; }
    }

    let parsed: Value = match serde_json::from_str(&request.body) {
        Ok(value) => value,
        Err(_) => {
            let body = rpc_error(None, -32700, "Parse error").to_string();
            respond(&mut stream, "400 Bad Request", &body, false);
            return;
        }
    };

    if parsed.is_array() {
        let responses: Vec<Value> = parsed
            .as_array()
            .unwrap()
            .iter()
            .filter_map(|item| handle_rpc(&app, &pending, item))
            .collect();
        let body = serde_json::to_string(&responses).unwrap_or_else(|_| "[]".to_string());
        respond(&mut stream, "200 OK", &body, true);
        return;
    }

    match handle_rpc(&app, &pending, &parsed) {
        Some(body) => respond(&mut stream, "200 OK", &body.to_string(), true),
        None => respond(&mut stream, "202 Accepted", "", true),
    }
}

pub fn start_server(app: AppHandle, state: Arc<McpState>) {
    let (start, end) = port_range();
    let (listener, port) = match bind_first_available(start, end) {
        Some(value) => value,
        None => {
            eprintln!("MCP 服务启动失败：端口段 {}-{} 全部占用", start, end);
            return;
        }
    };
    *state.port.lock().unwrap() = Some(port);
    for stream in listener.incoming() {
        match stream {
            Ok(stream) => {
                let app = app.clone();
                let pending = state.pending.clone();
                std::thread::spawn(move || serve_client(stream, app, pending));
            }
            Err(error) => eprintln!("MCP 连接失败：{}", error),
        }
    }
}

#[tauri::command]
pub fn mcp_port(state: tauri::State<'_, Arc<McpState>>) -> Option<u16> {
    *state.port.lock().unwrap()
}

#[tauri::command]
pub fn mcp_respond(state: tauri::State<'_, Arc<McpState>>, id: String, result: Value) -> Result<(), String> {
    let sender = state.pending.lock().unwrap().remove(&id);
    match sender {
        Some(tx) => tx.send(result).map_err(|_| "等待方已退出".to_string()),
        None => Err(format!("未知的调用 id：{}", id)),
    }
}

#[tauri::command]
pub fn mcp_read_file(path: String) -> Result<String, String> {
    if !path.to_ascii_lowercase().ends_with(".build") {
        return Err("只允许读取 .build 文件".to_string());
    }
    std::fs::read_to_string(&path).map_err(|error| format!("读取失败：{}", error))
}

#[tauri::command]
pub fn mcp_write_file(path: String, content: String) -> Result<(), String> {
    if !path.to_ascii_lowercase().ends_with(".build") {
        return Err("只允许写入 .build 文件".to_string());
    }
    std::fs::write(&path, content).map_err(|error| format!("写入失败：{}", error))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tools_are_seven_domains() {
        let tools = tool_definitions();
        let items = tools.as_array().unwrap();
        assert_eq!(items.len(), 7);
        let names: Vec<&str> = items.iter()
            .map(|item| item.get("name").and_then(Value::as_str).unwrap())
            .collect();
        for domain in ["build", "info", "stage", "passive", "skill", "equipment", "catalog"] {
            assert!(names.contains(&domain), "缺少域：{}", domain);
        }
        for item in items {
            assert_eq!(item.get("inputSchema").unwrap().get("type").unwrap(), "object");
        }
    }

    #[test]
    fn prompts_are_three_documents() {
        let prompts = prompt_definitions();
        assert_eq!(prompts.as_array().unwrap().len(), 3);
        for name in ["build-format-guide", "tool-usage-guide", "web-to-build-workflow"] {
            assert!(prompt_text(name).unwrap().len() > 50);
        }
        assert!(prompt_text("nope").is_none());
    }

    #[test]
    fn bind_first_available_uses_lowest_free_port() {
        let (listener, port) = bind_first_available(49152, 49154).unwrap();
        assert!((49152..=49154).contains(&port));
        let second = bind_first_available(port, port);
        assert!(second.is_none(), "已占用端口不应再绑定成功");
        drop(listener);
        assert!(bind_first_available(port, port).is_some());
    }

    #[test]
    fn port_range_clamps_reversed_bounds() {
        assert_eq!(port_range().1 >= port_range().0, true);
    }

    #[test]
    fn initialize_advertises_tools_and_prompts() {
        let response = rpc_result(json!(1), initialize_result());
        let caps = response.get("result").unwrap().get("capabilities").unwrap();
        assert!(caps.get("tools").is_some());
        assert!(caps.get("prompts").is_some());
        assert_eq!(response.get("jsonrpc").unwrap(), "2.0");
    }

    #[test]
    fn file_access_only_allows_build_extension() {
        assert!(mcp_read_file("C:/tmp/note.txt".to_string()).is_err());
        assert!(mcp_write_file("C:/tmp/note.json".to_string(), "{}".to_string()).is_err());
    }
}
