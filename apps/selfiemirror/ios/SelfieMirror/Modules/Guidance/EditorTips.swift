import SwiftUI
import TipKit

struct MirrorOutlineTip: Tip {
    var generation: String = ""
    var autoFitOnRelease = true
    var id: String { generation.isEmpty ? "MirrorOutlineTip" : "MirrorOutlineTip-\(generation)" }
    var title: Text { Text("Outline the mirror") }
    var message: Text? {
        Text(
            autoFitOnRelease
                ? "Move and resize the circle to match the mirror. Let go to fit it automatically."
                : "Move and resize the circle to match the mirror."
        )
    }
    var options: [Option] { [MaxDisplayCount(1)] }
}

struct VideoAlignmentTip: Tip {
    var generation: String = ""
    var id: String { generation.isEmpty ? "VideoAlignmentTip" : "VideoAlignmentTip-\(generation)" }
    var title: Text { Text("Position your mirror") }
    var message: Text? { Text("Move or resize the circle. This changes every photo in your video.") }
    var options: [Option] { [MaxDisplayCount(1)] }
}

struct PhotoOrderTip: Tip {
    var generation: String = ""
    var id: String { generation.isEmpty ? "PhotoOrderTip" : "PhotoOrderTip-\(generation)" }
    var title: Text { Text("Change the order") }
    var message: Text? { Text("Touch and hold a photo, then drag it into place.") }
    var options: [Option] { [MaxDisplayCount(1)] }
}
