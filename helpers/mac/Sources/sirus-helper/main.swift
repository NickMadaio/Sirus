import Darwin
import Foundation
import SirusHelperCore

// SIRUS macOS helper. One JSON request per line on stdin, one JSON reply per line on stdout.
// See packages/computer/src/helper-protocol.ts for the contract.

if let status = Disclaim.relaunchIfNeeded() { exit(status) }

signal(SIGPIPE, SIG_IGN)
setvbuf(stdout, nil, _IOLBF, 0)

while let line = readLine(strippingNewline: true) {
    if line.allSatisfy(\.isWhitespace) { continue }
    let reply = Dispatcher.respond(to: line) + "\n"
    if fputs(reply, stdout) < 0 { exit(0) }
    fflush(stdout)
}
