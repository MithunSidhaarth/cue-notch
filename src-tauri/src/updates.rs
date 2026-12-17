// "A newer Cue is out": asks GitHub which release is the latest and tells the
// island when it is newer than the running build. One small request on launch
// and then twice a day. The Settings switch turns it off, and Pause stops it,
// like every other network call.

use std::sync::atomic::Ordering;
use std::time::Duration;

use serde::Serialize;
use serde_json::Value;

const LATEST: &str = "https://api.github.com/repos/MithunSidhaarth/cue-notch/releases/latest";
const PAGE: &str = "https://cue.mithunsidhaarth.in/download";

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct NewVersion {
    pub version: String,
    /// Where to get it: the site's download page.
    pub url: String,
}

/// "v2.1.0" or "2.1.0" as numbers; anything after a `-` or `+` is ignored.
fn parts(version: &str) -> Option<[u64; 3]> {
    let core = version.trim().trim_start_matches(['v', 'V']);
    let core = core.split(['-', '+']).next()?;
    let mut out = [0u64; 3];
    let mut seen = 0;
    for (i, piece) in core.split('.').enumerate() {
        if i >= 3 {
            return None;
        }
        out[i] = piece.parse().ok()?;
        seen += 1;
    }
    (seen >= 1).then_some(out)
}

/// True when `latest` is a higher version than `current`.
pub fn is_newer(latest: &str, current: &str) -> bool {
    match (parts(latest), parts(current)) {
        (Some(a), Some(b)) => a > b,
        _ => false,
    }
}

/// The release in a GitHub answer, when it is a stable one newer than `current`.
fn newer_release(json: &Value, current: &str) -> Option<NewVersion> {
    if json.get("draft").and_then(Value::as_bool).unwrap_or(false)
        || json.get("prerelease").and_then(Value::as_bool).unwrap_or(false)
    {
        return None;
    }
    let tag = json.get("tag_name")?.as_str()?;
    if !is_newer(tag, current) {
        return None;
    }
    Some(NewVersion { version: tag.trim_start_matches(['v', 'V']).to_string(), url: PAGE.to_string() })
}

/// Asks GitHub. `None` when nothing newer is out, or when Cue is paused, or
/// the request fails: a missed check is simply tried again later.
#[tauri::command]
pub async fn check_for_update() -> Option<NewVersion> {
    if crate::integrations::PAUSED.load(Ordering::Relaxed) {
        return None;
    }
    let http = reqwest::Client::builder().timeout(Duration::from_secs(10)).build().ok()?;
    let response = http
        .get(LATEST)
        .header("Accept", "application/vnd.github+json")
        .header("User-Agent", "Cue")
        .send()
        .await
        .ok()?;
    if !response.status().is_success() {
        return None;
    }
    let body = response.bytes().await.ok()?;
    if body.len() > crate::net::MAX_ERROR_BODY * 16 {
        return None;
    }
    let json: Value = serde_json::from_slice(&body).ok()?;
    newer_release(&json, env!("CARGO_PKG_VERSION"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn compares_versions_as_numbers() {
        assert!(is_newer("v2.0.1", "2.0.0"));
        assert!(is_newer("2.10.0", "2.9.0"));
        assert!(is_newer("v3.0.0", "2.9.9"));
        assert!(!is_newer("v2.0.0", "2.0.0"));
        assert!(!is_newer("v1.9.9", "2.0.0"));
        assert!(!is_newer("v0.4.4", "2.0.0"));
    }

    #[test]
    fn short_and_decorated_versions_read() {
        assert!(is_newer("v2.1", "2.0.0"));
        assert!(is_newer("2.0.1-beta.1", "2.0.0"));
        assert!(!is_newer("nightly", "2.0.0"));
        assert!(!is_newer("v2.0.0.1", "2.0.0"));
        assert!(!is_newer("", "2.0.0"));
    }

    #[test]
    fn only_a_stable_newer_release_counts() {
        let stable = json!({ "tag_name": "v2.1.0", "draft": false, "prerelease": false });
        assert_eq!(
            newer_release(&stable, "2.0.0"),
            Some(NewVersion { version: "2.1.0".into(), url: PAGE.into() })
        );
        assert_eq!(newer_release(&stable, "2.1.0"), None);
        assert_eq!(newer_release(&json!({ "tag_name": "v2.1.0", "prerelease": true }), "2.0.0"), None);
        assert_eq!(newer_release(&json!({ "tag_name": "v2.1.0", "draft": true }), "2.0.0"), None);
        assert_eq!(newer_release(&json!({ "message": "Not Found" }), "2.0.0"), None);
    }
}
