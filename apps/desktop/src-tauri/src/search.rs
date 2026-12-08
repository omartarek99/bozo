//! User-requested web searches for local and compatible models.
//! Only the current query crosses this boundary. No model credentials, history,
//! page fetches, or URLs chosen by the model are involved.

use std::time::Duration;

use futures_util::StreamExt;
use reqwest::{Client, Url};
use serde::Serialize;
use serde_json::Value;

use crate::claude::ChatError;

const SEARCH_URL: &str = "https://puri.li/api/search";
const MAX_RESPONSE_BYTES: usize = 512 * 1024;

#[derive(Debug, Serialize)]
pub struct ResultItem {
    pub url: String,
    pub title: String,
    pub description: String,
}

pub fn query(messages: &[Value]) -> Result<String, ChatError> {
    let current = messages.last().filter(|m| m["role"] == "user");
    let text = current
        .and_then(|m| match &m["content"] {
            Value::String(s) => Some(s.as_str()),
            Value::Array(blocks) => blocks
                .iter()
                .rev()
                .find(|b| b["type"] == "text")
                .and_then(|b| b["text"].as_str()),
            _ => None,
        })
        .unwrap_or("")
        .trim();
    if text.is_empty() || text.chars().count() > 300 {
        return Err(ChatError::api(
            "Use 1 to 300 characters for web search.".into(),
        ));
    }
    Ok(text.to_owned())
}

fn clean(value: &Value, limit: usize) -> String {
    value
        .as_str()
        .unwrap_or("")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .filter(|c| {
            !c.is_control()
                && !matches!(c,
            '\u{061c}' | '\u{200b}'..='\u{200f}' | '\u{202a}'..='\u{202e}' |
            '\u{2060}'..='\u{206f}' | '\u{feff}')
        })
        .take(limit)
        .collect()
}

fn parse(data: &Value) -> Result<Vec<ResultItem>, ChatError> {
    let entries = data["results"].as_array().ok_or_else(unavailable)?;
    let mut results = Vec::<ResultItem>::new();
    for entry in entries {
        let Some(raw) = entry["url"].as_str().filter(|s| s.len() <= 2048) else {
            continue;
        };
        let Ok(mut url) = Url::parse(raw) else {
            continue;
        };
        if !matches!(url.scheme(), "https" | "http")
            || !url.has_host()
            || !url.username().is_empty()
            || url.password().is_some()
        {
            continue;
        }
        url.set_fragment(None);
        let title = clean(&entry["title"], 120);
        if title.is_empty() || results.iter().any(|item| item.url == url.as_str()) {
            continue;
        }
        results.push(ResultItem {
            url: url.to_string(),
            title,
            description: clean(&entry["description"], 400),
        });
        if results.len() == 4 {
            break;
        }
    }
    if results.is_empty() {
        return Err(ChatError::api(
            "No web results found. Try fewer keywords.".into(),
        ));
    }
    Ok(results)
}

fn unavailable() -> ChatError {
    ChatError {
        kind: "search_unavailable",
        message: "Web search is unavailable. Try again or send a regular chat.".into(),
        retryable: true,
    }
}

pub async fn lookup(client: &Client, query: &str) -> Result<Vec<ResultItem>, ChatError> {
    let mut url = Url::parse(SEARCH_URL).expect("fixed HTTPS search URL");
    url.query_pairs_mut().append_pair("q", query);
    let response = client
        .get(url)
        .timeout(Duration::from_secs(12))
        .header("accept", "application/json")
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|_| unavailable())?;
    let mut stream = response.bytes_stream();
    let mut data = Vec::new();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|_| unavailable())?;
        if data.len() + chunk.len() > MAX_RESPONSE_BYTES {
            return Err(unavailable());
        }
        data.extend_from_slice(&chunk);
    }
    parse(&serde_json::from_slice(&data).map_err(|_| unavailable())?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn only_current_user_text_can_be_searched() {
        let mut messages = vec![
            json!({"role":"user","content":"private history"}),
            json!({"role":"assistant","content":"also private"}),
        ];
        assert!(query(&messages).is_err());
        messages
            .push(json!({"role":"user","content":[{"type":"tool_result","content":"ignored"}]}));
        assert!(query(&messages).is_err());
        messages.push(json!({"role":"user","content":[{"type":"tool_result","content":"private"},{"type":"text","text":"  東京 weather  "}]}));
        assert_eq!(query(&messages).unwrap(), "東京 weather");
        assert!(query(&[json!({"role":"user","content":"x".repeat(301)})]).is_err());
    }

    #[test]
    fn links_are_bounded_unique_and_safe_for_the_browser() {
        let mut entries = vec![
            json!({"url":"file:///bad","title":"local"}),
            json!({"url":"javascript:evil()","title":"script"}),
            json!({"url":"https://fake@evil.test","title":"misleading"}),
            json!({"url":"https://example.org#top","title":"Test\u{202e} page","description":"文".repeat(800)}),
            json!({"url":"https://example.org/","title":"duplicate"}),
        ];
        for i in 0..8 {
            entries.push(json!({"url":format!("https://example.org/{i}"),"title":"a page"}));
        }
        let results = parse(&json!({"results":entries})).unwrap();
        assert_eq!(results.len(), 4);
        assert_eq!(results[0].url, "https://example.org/");
        assert_eq!(results[0].title, "Test page");
        assert_eq!(results[0].description.chars().count(), 400);
        assert_eq!(results[1].url, "https://example.org/0");
    }

    #[test]
    fn empty_and_unavailable_searches_do_not_become_model_answers() {
        assert!(parse(&json!({"results":[]}))
            .unwrap_err()
            .message
            .contains("No web results"));
        assert_eq!(
            parse(&json!({"error":"down"})).unwrap_err().kind,
            "search_unavailable"
        );
    }
}
