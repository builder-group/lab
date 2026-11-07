use swift_rs::{swift, Bool, Int, SRString};

swift!(pub fn yadori_v2_macos_apply_window_liquid_glass(window_ptr: Int) -> Bool);
swift!(pub fn yadori_v2_macos_set_window_document(window_ptr: Int, is_edited: Bool, path: &SRString) -> Bool);
swift!(pub fn yadori_v2_macos_note_recent_document(path: &SRString) -> Bool);
swift!(pub fn yadori_v2_macos_hold_termination(should_hold: Int) -> Bool);
swift!(pub fn yadori_v2_macos_open_link(link: &SRString) -> Bool);
