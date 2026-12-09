// Reading a surface claim file (contract: packages/contracts/schema/surface-claim.schema.json)
// and deciding whether it is still live. Pure: the caller supplies the file texts and the time.
use serde::Deserialize;

/// A claim is live for this long after its last heartbeat.
pub const LIVE_WINDOW_MS: i64 = 30_000;

#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Claim {
    format: String,
    version: u32,
    surface: String,
    pub owner: String,
    pub pid: u32,
    heartbeat_at: String,
}

impl Claim {
    fn is_well_formed(&self) -> bool {
        self.format == "sirus-surface-claim"
            && self.version == 1
            && self.surface == "chatbar"
            && !self.owner.trim().is_empty()
            && self.pid > 0
    }
}

/// Parse one claim file. Anything malformed is `None`: such files are ignored, never deleted.
pub fn parse_claim(text: &str) -> Option<Claim> {
    serde_json::from_str::<Claim>(text).ok().filter(Claim::is_well_formed)
}

/// Milliseconds since the Unix epoch for `YYYY-MM-DDTHH:MM:SS[.fff](Z|+HH:MM|-HH:MM)`.
pub fn parse_iso_ms(text: &str) -> Option<i64> {
    let bytes = text.as_bytes();
    let number = |from: usize, len: usize| -> Option<i64> {
        let part = text.get(from..from + len)?;
        part.bytes().all(|b| b.is_ascii_digit()).then(|| part.parse().ok())?
    };
    let separators = [(4, b'-'), (7, b'-'), (10, b'T'), (13, b':'), (16, b':')];
    if bytes.len() < 20 || separators.iter().any(|(at, c)| bytes[*at] != *c) {
        return None;
    }
    let (year, month, day) = (number(0, 4)?, number(5, 2)?, number(8, 2)?);
    let (hour, minute, second) = (number(11, 2)?, number(14, 2)?, number(17, 2)?);
    if !(1..=12).contains(&month) || !(1..=31).contains(&day) || hour > 23 || minute > 59 || second > 60 {
        return None;
    }
    let (millis, rest) = split_fraction(text.get(19..)?)?;
    let offset_ms = parse_offset(rest)?;
    let seconds = days_from_civil(year, month, day) * 86_400 + hour * 3600 + minute * 60 + second;
    Some(seconds * 1000 + millis - offset_ms)
}

/// `.123456Z` becomes (123, "Z"); no fraction gives (0, rest).
fn split_fraction(rest: &str) -> Option<(i64, &str)> {
    let Some(fraction) = rest.strip_prefix('.') else { return Some((0, rest)) };
    let digits = fraction.bytes().take_while(u8::is_ascii_digit).count();
    if digits == 0 {
        return None;
    }
    let millis = format!("{:0<3}", &fraction[..digits.min(3)]).parse().ok()?;
    Some((millis, &fraction[digits..]))
}

fn parse_offset(text: &str) -> Option<i64> {
    if text == "Z" {
        return Some(0);
    }
    let sign = match text.as_bytes().first()? {
        b'+' => 1,
        b'-' => -1,
        _ => return None,
    };
    let (hours, minutes) = text.get(1..)?.split_once(':')?;
    let (h, m): (i64, i64) = (hours.parse().ok()?, minutes.parse().ok()?);
    (hours.len() == 2 && minutes.len() == 2 && h < 24 && m < 60).then_some(sign * (h * 60 + m) * 60_000)
}

/// Days since 1970-01-01 (proleptic Gregorian; Howard Hinnant's algorithm).
fn days_from_civil(year: i64, month: i64, day: i64) -> i64 {
    let y = if month <= 2 { year - 1 } else { year };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let doy = (153 * (month + if month > 2 { -3 } else { 9 }) + 2) / 5 + day - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

/// The first live claim among `files` (texts, in a stable order). A claim is live when it parses
/// and its heartbeat is at most 30 s old. A heartbeat from the future (a skewed clock) counts as
/// fresh, up to the same window.
///
/// The pid is not probed: `libc` is not a dependency, so the heartbeat alone proves liveness. A
/// companion that exits stops beating and its claim lapses within 30 s.
pub fn live_claim(files: &[String], now_ms: i64) -> Option<Claim> {
    files.iter().filter_map(|text| parse_claim(text)).find(|claim| {
        parse_iso_ms(&claim.heartbeat_at).is_some_and(|beat| (now_ms - beat).abs() <= LIVE_WINDOW_MS)
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const NOW: i64 = 1_796_810_400_000; // 2026-12-09T10:00:00Z

    fn file(owner: &str, beat: &str) -> String {
        format!(
            r#"{{"format":"sirus-surface-claim","version":1,"surface":"chatbar","owner":"{owner}","pid":4242,"heartbeatAt":"{beat}"}}"#
        )
    }

    #[test]
    fn iso_timestamps_become_epoch_milliseconds() {
        assert_eq!(parse_iso_ms("1970-01-01T00:00:00Z"), Some(0));
        assert_eq!(parse_iso_ms("2026-12-09T10:00:00.000Z"), Some(NOW));
        assert_eq!(parse_iso_ms("2026-12-09T10:00:00.5Z"), Some(NOW + 500));
        assert_eq!(parse_iso_ms("2026-12-09T10:00:00.123456Z"), Some(NOW + 123));
        assert_eq!(parse_iso_ms("2026-12-09T11:00:00+01:00"), Some(NOW));
        assert_eq!(parse_iso_ms("2026-12-09T05:00:00-05:00"), Some(NOW));
        assert_eq!(parse_iso_ms("2024-02-29T00:00:00Z"), Some(1_709_164_800_000));
    }

    #[test]
    fn bad_timestamps_are_refused() {
        for bad in [
            "", "soon", "2026-12-09", "2026-12-09 10:00:00Z", "2026-13-09T10:00:00Z",
            "2026-12-09T25:00:00Z", "2026-12-09T10:00:00", "2026-12-09T10:00:00.Z",
            "2026-12-09T10:00:00+0100", "2026-12-09T1x:00:00Z", "2026-12-09T10:00:00é",
        ] {
            assert_eq!(parse_iso_ms(bad), None, "{bad}");
        }
    }

    #[test]
    fn a_fresh_claim_is_live() {
        let live = live_claim(&[file("Companion", "2026-12-09T09:59:45.000Z")], NOW);
        assert_eq!(live.map(|c| c.owner), Some("Companion".to_owned()));
    }

    #[test]
    fn the_window_is_thirty_seconds() {
        let edge = file("A", "2026-12-09T09:59:30.000Z");
        let late = file("A", "2026-12-09T09:59:29.999Z");
        assert!(live_claim(&[edge], NOW).is_some());
        assert!(live_claim(&[late], NOW).is_none());
    }

    #[test]
    fn a_far_future_heartbeat_is_not_live() {
        assert!(live_claim(&[file("A", "2026-12-09T10:05:00.000Z")], NOW).is_none());
        assert!(live_claim(&[file("A", "2026-12-09T10:00:10.000Z")], NOW).is_some());
    }

    #[test]
    fn malformed_or_foreign_files_are_ignored() {
        let good = file("Good", "2026-12-09T10:00:00.000Z");
        let files = [
            "not json".to_owned(),
            "{}".to_owned(),
            good.replace("chatbar", "home"),
            good.replace("\"version\":1", "\"version\":2"),
            good.replace("Good", ""),
            good.replace("4242", "0"),
            good.replace("}", ",\"extra\":1}"),
            file("Stale", "2020-01-01T00:00:00.000Z"),
            file("Bad", "yesterday"),
            good,
        ];
        assert_eq!(live_claim(&files, NOW).map(|c| c.owner), Some("Good".to_owned()));
    }

    #[test]
    fn no_files_means_no_claim() {
        assert_eq!(live_claim(&[], NOW), None);
    }
}
