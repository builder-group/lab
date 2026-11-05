//! IDs as distinct string types, so a run ID can't stand in for a placement ID

use serde::{Deserialize, Serialize};
use specta::Type;

macro_rules! id {
    ($($name:ident),+ $(,)?) => {
        $(
            #[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize, Type)]
            #[serde(transparent)]
            pub struct $name(pub String);

            impl $name {
                pub fn new(value: impl Into<String>) -> Self {
                    return Self(value.into());
                }

                pub fn as_str(&self) -> &str {
                    return &self.0;
                }
            }

            impl std::fmt::Display for $name {
                fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
                    return formatter.write_str(&self.0);
                }
            }
        )+
    };
}

id!(
    PartId, CanvasId, PlacementId, FrameId, GroupId, RunId, JointId, NoteId, PortId, PackId, PortKindId, DomainId,
    RuleId, TableId, SourceId, CurrencyCode,
);
