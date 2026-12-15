//! Where the ship can go in one decision interval.
//!
//! A location is either a consuming hub, where the cargo can be sold, or a point from
//! which the next interval's destination can be chosen. Hubs are terminal in this first
//! model.

use std::collections::{BTreeMap, BTreeSet};

use serde::{Deserialize, Serialize};

use crate::error::{Error, Result};

/// A directed graph of one-interval voyages.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Network {
    locations: BTreeSet<String>,
    hubs: BTreeSet<String>,
    edges: BTreeMap<String, Vec<String>>,
}

impl Network {
    /// Build and check a route network.
    pub fn new(
        locations: BTreeSet<String>,
        hubs: BTreeSet<String>,
        edges: BTreeMap<String, Vec<String>>,
    ) -> Result<Self> {
        if locations.is_empty() {
            return Err(Error::Input("the route network has no locations".into()));
        }
        for hub in &hubs {
            if !locations.contains(hub) {
                return Err(Error::Input(format!(
                    "hub {hub} is not a location in the route network"
                )));
            }
            if edges.get(hub).is_some_and(|out| !out.is_empty()) {
                return Err(Error::Input(format!(
                    "hub {hub} has outgoing edges; hubs are terminal in this model"
                )));
            }
        }
        for (from, tos) in &edges {
            if !locations.contains(from) {
                return Err(Error::Input(format!(
                    "route edge starts at unknown location {from}"
                )));
            }
            let mut seen = BTreeSet::new();
            for to in tos {
                if !locations.contains(to) {
                    return Err(Error::Input(format!(
                        "route edge {from} -> {to} ends at an unknown location"
                    )));
                }
                if !seen.insert(to) {
                    return Err(Error::Input(format!(
                        "route edge {from} -> {to} is listed twice"
                    )));
                }
            }
        }

        Ok(Self {
            locations,
            hubs,
            edges,
        })
    }

    /// Recheck a network that was read from a document rather than built here.
    pub fn revalidate(&self) -> Result<()> {
        Self::new(
            self.locations.clone(),
            self.hubs.clone(),
            self.edges.clone(),
        )
        .map(|_| ())
    }

    /// All locations, consuming and transiting.
    pub fn locations(&self) -> &BTreeSet<String> {
        &self.locations
    }

    /// Locations where cargo can be sold.
    pub fn hubs(&self) -> &BTreeSet<String> {
        &self.hubs
    }

    /// Whether a location is a consuming hub.
    pub fn is_hub(&self, location: &str) -> bool {
        self.hubs.contains(location)
    }

    /// Where a ship can go next from a location.
    pub fn outgoing(&self, location: &str) -> &[String] {
        self.edges.get(location).map(Vec::as_slice).unwrap_or(&[])
    }

    /// Only the voyages that can still reach one hub.
    ///
    /// This is a restriction on what the operator may do, not a different market. Used as
    /// the committed baseline against which the value of destination flexibility is read.
    pub fn restricted_to_hub(&self, hub: &str) -> Result<Self> {
        if !self.hubs.contains(hub) {
            return Err(Error::Input(format!("{hub} is not a hub in this network")));
        }

        let mut allowed = BTreeSet::new();
        allowed.insert(hub.to_owned());
        loop {
            let mut changed = false;
            for (from, tos) in &self.edges {
                if self.hubs.contains(from) || allowed.contains(from) {
                    continue;
                }
                if tos.iter().any(|to| allowed.contains(to)) {
                    allowed.insert(from.clone());
                    changed = true;
                }
            }
            if !changed {
                break;
            }
        }

        let mut edges = BTreeMap::new();
        for from in &allowed {
            if self.hubs.contains(from) {
                continue;
            }
            let tos: Vec<String> = self
                .edges
                .get(from)
                .into_iter()
                .flatten()
                .filter(|to| allowed.contains(*to))
                .cloned()
                .collect();
            if !tos.is_empty() {
                edges.insert(from.clone(), tos);
            }
        }

        let mut hubs = BTreeSet::new();
        hubs.insert(hub.to_owned());

        Ok(Self {
            locations: allowed,
            hubs,
            edges,
        })
    }
}
