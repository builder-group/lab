//! The connections of a project as a graph of ports. Runs and joints are both just edges here; what they carry is the
//! business of the analysis modules.

use crate::ids::{JointId, RunId};
use crate::project::{PortRef, Project};
use std::collections::{BTreeMap, BTreeSet};

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ConnectionVia {
    Run(RunId),
    Joint(JointId),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Connection {
    pub a: PortRef,
    pub b: PortRef,
    pub via: ConnectionVia,
}

impl Connection {
    /// Stable whichever way round the ports were drawn
    pub fn key(&self) -> String {
        let name = |port: &PortRef| format!("{}.{}", port.placement_id, port.port_id);
        let (first, second) = if self.a <= self.b { (&self.a, &self.b) } else { (&self.b, &self.a) };
        return format!("{}~{}", name(first), name(second));
    }
}

#[derive(Debug, Default)]
pub struct PortGraph {
    connections: Vec<Connection>,
    neighbours: BTreeMap<PortRef, Vec<PortRef>>,
}

impl PortGraph {
    pub fn build(project: &Project) -> Self {
        let mut graph = Self::default();
        for (id, run) in &project.runs {
            for conductor in &run.conductors {
                graph.add(conductor.a.clone(), conductor.b.clone(), ConnectionVia::Run(id.clone()));
            }
        }
        for (id, joint) in &project.joints {
            graph.add(joint.a.clone(), joint.b.clone(), ConnectionVia::Joint(id.clone()));
        }
        return graph;
    }

    fn add(&mut self, a: PortRef, b: PortRef, via: ConnectionVia) {
        self.neighbours.entry(a.clone()).or_default().push(b.clone());
        self.neighbours.entry(b.clone()).or_default().push(a.clone());
        self.connections.push(Connection { a, b, via });
    }

    pub fn connections(&self) -> &[Connection] {
        return &self.connections;
    }

    pub fn neighbours(&self, port: &PortRef) -> &[PortRef] {
        return self.neighbours.get(port).map(Vec::as_slice).unwrap_or(&[]);
    }

    /// Every port reachable from `start` through connections, including `start`
    pub fn reachable(&self, start: &PortRef) -> BTreeSet<PortRef> {
        let mut seen = BTreeSet::new();
        let mut pending = vec![start.clone()];
        while let Some(port) = pending.pop() {
            if seen.insert(port.clone()) {
                pending.extend(self.neighbours(&port).iter().cloned());
            }
        }
        return seen;
    }
}
