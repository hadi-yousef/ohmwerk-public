// swift-tools-version:5.10
// Mac-Hülle der Engine, keine Fremdpakete. Bauen: sh app/bauen.sh (braucht nur die Xcode-Befehlszeilenwerkzeuge)
import PackageDescription

let package = Package(
    name: "Engine",
    platforms: [.macOS(.v14)],
    targets: [.executableTarget(name: "Engine", path: "Sources/Engine")]
)
