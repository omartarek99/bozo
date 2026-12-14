//! Lazy, private CPU inference. The model and binaries ship in the installer.
use crate::claude::ChatError;
use std::{
    net::TcpListener,
    path::Path,
    process::{Child, Command, Stdio},
    sync::Mutex,
    time::Duration,
};

pub const MODEL: &str = "bozo-local";
struct Worker {
    child: Child,
    url: String,
    key: String,
}
impl Drop for Worker {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

#[derive(Default)]
pub struct LocalChat(Mutex<Option<Worker>>);

fn unavailable() -> ChatError {
    ChatError::api(
        "Built-in chat couldn't start. Please reopen Bozo or reinstall the full Windows package."
            .into(),
    )
}

impl LocalChat {
    pub fn stop(&self) {
        if let Ok(mut guard) = self.0.lock() {
            guard.take();
        }
    }

    fn launch(&self, dir: &Path) -> Result<(String, String), ChatError> {
        let mut guard = self.0.lock().map_err(|_| unavailable())?;
        if let Some(worker) = guard.as_mut() {
            if matches!(worker.child.try_wait(), Ok(None)) {
                return Ok((worker.url.clone(), worker.key.clone()));
            }
        }
        guard.take();
        let model = dir.join("qwen.gguf");
        if !model.is_file() {
            return Err(unavailable());
        }
        let listener = TcpListener::bind(("127.0.0.1", 0)).map_err(|_| unavailable())?;
        let port = listener.local_addr().map_err(|_| unavailable())?.port();
        let key = uuid::Uuid::new_v4().to_string();
        let url = format!("http://127.0.0.1:{port}/v1");
        let mut command = Command::new(dir.join("llama-server.exe"));
        command
            .current_dir(dir)
            .arg("-m")
            .arg(model)
            .args([
                "--host",
                "127.0.0.1",
                "--port",
                &port.to_string(),
                "--alias",
                MODEL,
                "--no-webui",
                "--no-slots",
                "-c",
                "4096",
                "-np",
                "1",
                "-t",
                "4",
                "--no-warmup",
            ])
            .env("LLAMA_API_KEY", &key)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x08000000); // CREATE_NO_WINDOW
        }
        drop(listener);
        let child = command.spawn().map_err(|_| unavailable())?;
        *guard = Some(Worker {
            child,
            url: url.clone(),
            key: key.clone(),
        });
        Ok((url, key))
    }

    pub async fn ready(
        &self,
        dir: &Path,
        cancel: &std::sync::atomic::AtomicBool,
    ) -> Result<(String, String), ChatError> {
        let (url, key) = self.launch(dir)?;
        let probe = reqwest::Client::builder()
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_millis(700))
            .build()
            .map_err(|_| unavailable())?;
        let deadline = std::time::Instant::now() + Duration::from_secs(60);
        while std::time::Instant::now() < deadline {
            if cancel.load(std::sync::atomic::Ordering::Relaxed) {
                return Err(ChatError::cancelled());
            }
            let running = self
                .0
                .lock()
                .map_err(|_| unavailable())?
                .as_mut()
                .is_some_and(|w| w.key == key && matches!(w.child.try_wait(), Ok(None)));
            if !running {
                return Err(unavailable());
            }
            if let Ok(response) = probe
                .get(format!("{url}/models"))
                .bearer_auth(&key)
                .send()
                .await
            {
                if response.status().is_success() {
                    return Ok((url, key));
                }
            }
            tokio::time::sleep(Duration::from_millis(150)).await;
        }
        self.stop();
        Err(unavailable())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn missing_bundle_stays_offline() {
        let local = LocalChat::default();
        assert!(local.launch(Path::new("missing-bozo-model")).is_err());
        assert!(local.0.lock().unwrap().is_none());
    }
}
