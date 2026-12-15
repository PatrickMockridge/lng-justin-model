//! The browser surface of the core.
//!
//! This crate holds no model logic. A case document in, a result document out; both come
//! from the same core and the same serialization the Python surface uses.

use justin_core::{Action, CaseSpec, Voyage, VoyageStart};
use wasm_bindgen::prelude::*;

fn failure(error: impl std::fmt::Display) -> JsValue {
    JsValue::from_str(&error.to_string())
}

/// Value a case: the best action, its physical ledger and destination flexibility.
#[wasm_bindgen]
pub fn evaluate(case_json: &str) -> Result<String, JsValue> {
    let case: CaseSpec = serde_json::from_str(case_json).map_err(failure)?;
    let evaluation = case.evaluate().map_err(failure)?;
    serde_json::to_string(&evaluation).map_err(failure)
}

/// Report the decision at the current state without the flexibility comparison.
#[wasm_bindgen]
pub fn decide(case_json: &str) -> Result<String, JsValue> {
    let case: CaseSpec = serde_json::from_str(case_json).map_err(failure)?;
    let decision = case.decide().map_err(failure)?;
    serde_json::to_string(&decision).map_err(failure)
}

/// Value one more mole of boil-off at the current state, in money per mole.
#[wasm_bindgen]
pub fn marginal_bog_value(case_json: &str) -> Result<f64, JsValue> {
    let case: CaseSpec = serde_json::from_str(case_json).map_err(failure)?;
    case.marginal_bog_value().map_err(failure)
}

/// A voyage session kept inside the core.
#[wasm_bindgen]
pub struct VoyageSession {
    inner: Voyage,
}

#[wasm_bindgen]
impl VoyageSession {
    /// Start a voyage from a start document.
    #[wasm_bindgen(constructor)]
    pub fn new(start_json: &str) -> Result<VoyageSession, JsValue> {
        let start: VoyageStart = serde_json::from_str(start_json).map_err(failure)?;
        Ok(Self {
            inner: Voyage::new(start).map_err(failure)?,
        })
    }

    /// Advance by at most the requested number of fixed ticks.
    pub fn advance(&mut self, ticks: u32) -> Result<String, JsValue> {
        let snapshot = self.inner.advance(ticks).map_err(failure)?;
        serde_json::to_string(&snapshot).map_err(failure)
    }

    /// Choose an action at the current decision point.
    pub fn choose(&mut self, action_json: &str) -> Result<String, JsValue> {
        let action: Action = serde_json::from_str(action_json).map_err(failure)?;
        let snapshot = self.inner.choose(action).map_err(failure)?;
        serde_json::to_string(&snapshot).map_err(failure)
    }

    /// Compute the current valuation and return a fresh snapshot.
    pub fn value(&mut self) -> Result<String, JsValue> {
        let snapshot = self.inner.value().map_err(failure)?;
        serde_json::to_string(&snapshot).map_err(failure)
    }

    /// Return the current snapshot without valuation.
    pub fn snapshot(&self) -> Result<String, JsValue> {
        let snapshot = self.inner.snapshot().map_err(failure)?;
        serde_json::to_string(&snapshot).map_err(failure)
    }
}
