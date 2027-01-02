// swift-tools-version: 5.9

// The play-along page as an app of the iPad, so an MPK on its USB-C port can reach it. No Safari reads a music keyboard.
// page.html is not kept here: python3 mac/build.py OUT writes this folder with the page in it to OUT/PlayAlong.swiftpm.
import PackageDescription
import AppleProductTypes

let package = Package(
    name: "MPK play-along",
    platforms: [
        .iOS("17.0")
    ],
    products: [
        .iOSApplication(
            name: "MPK play-along",
            targets: ["AppModule"],
            bundleIdentifier: "com.thebonhomme.mpk-play-along.ipad",
            displayVersion: "1.0",
            bundleVersion: "1",
            appIcon: .asset("AppIcon"),
            accentColor: .asset("AccentColor"),
            supportedDeviceFamilies: [
                .pad,
                .phone
            ],
            supportedInterfaceOrientations: [
                .landscapeRight,
                .landscapeLeft,
                .portrait,
                .portraitUpsideDown(.when(deviceFamilies: [.pad]))
            ],
            capabilities: [
                .microphone(purposeString: "So it can follow a song that plays in the room, when you ask it to. The sound stays on this iPad and is never saved.")
            ],
            appCategory: .music,
            additionalInfoPlistContentFilePath: "More.plist"
        )
    ],
    targets: [
        .executableTarget(
            name: "AppModule",
            path: ".",
            exclude: ["More.plist"],
            resources: [.copy("page.html")]
        )
    ]
)
