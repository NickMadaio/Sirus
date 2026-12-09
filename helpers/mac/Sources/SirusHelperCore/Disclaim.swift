import Darwin
import Foundation

nonisolated(unsafe) private var disclaimedChildPid: pid_t = 0

private func forwardSignalToChild(_ signal: Int32) {
    if disclaimedChildPid > 0 { kill(disclaimedChildPid, signal) }
}

/// macOS charges TCC checks (Accessibility, Screen Recording) to the "responsible process": the launching app,
/// not the helper. To be its own TCC subject the helper re-executes itself once with the responsibility
/// disclaimed, using the private `responsibility_spawnattrs_setdisclaim`. stdio is inherited, so the second
/// process is the one the client actually talks to.
public enum Disclaim {
    static let markerKey = "SIRUS_HELPER_DISCLAIMED"
    static let optOutKey = "SIRUS_HELPER_NO_DISCLAIM"

    public static func responsiblePid(for pid: pid_t) -> Int? {
        guard let sym = dlsym(UnsafeMutableRawPointer(bitPattern: -2), "responsibility_get_pid_responsible_for_pid")
        else { return nil }
        typealias Fn = @convention(c) (pid_t) -> pid_t
        let result = unsafeBitCast(sym, to: Fn.self)(pid)
        return result > 0 ? Int(result) : nil
    }

    public static func shouldRelaunch(environment: [String: String]) -> Bool {
        environment[markerKey] != "1" && environment[optOutKey] != "1"
    }

    /// Runs the helper as a disclaimed child and returns its exit status; nil means "run in this process instead".
    public static func relaunchIfNeeded() -> Int32? {
        let env = ProcessInfo.processInfo.environment
        guard shouldRelaunch(environment: env), let path = Bundle.main.executablePath,
            let sym = dlsym(UnsafeMutableRawPointer(bitPattern: -2), "responsibility_spawnattrs_setdisclaim")
        else { return nil }
        typealias SetDisclaim = @convention(c) (UnsafeMutablePointer<posix_spawnattr_t?>, Int32) -> Int32

        var attr: posix_spawnattr_t? = nil
        guard posix_spawnattr_init(&attr) == 0 else { return nil }
        defer { posix_spawnattr_destroy(&attr) }
        guard unsafeBitCast(sym, to: SetDisclaim.self)(&attr, 1) == 0 else { return nil }

        var childEnv = env
        childEnv[markerKey] = "1"
        let envp = childEnv.map { strdup("\($0.key)=\($0.value)") } + [nil]
        let argv: [UnsafeMutablePointer<CChar>?] = [strdup(path), nil]
        defer { (envp + argv).forEach { free($0) } }

        var pid: pid_t = 0
        guard posix_spawn(&pid, path, nil, &attr, argv, envp) == 0 else { return nil }
        disclaimedChildPid = pid
        for sig in [SIGTERM, SIGINT, SIGHUP] {
            signal(sig, forwardSignalToChild)
        }
        var status: Int32 = 0
        while waitpid(pid, &status, 0) == -1 && errno == EINTR {}
        // WIFEXITED / WEXITSTATUS are macros in C; decode by hand.
        return (status & 0x7f) == 0 ? (status >> 8) & 0xff : 128 + (status & 0x7f)
    }
}
