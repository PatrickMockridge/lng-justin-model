//! The Python surface of the core.
//!
//! A case document in, a result document out. Valuation, physics and their types stay in
//! the core; Python receives the same serialized result as the browser.

use justin_core::{Action, CaseSpec, Voyage, VoyageStart};
use pyo3::exceptions::PyValueError;
use pyo3::prelude::*;

fn failure(error: impl std::fmt::Display) -> PyErr {
    PyValueError::new_err(error.to_string())
}

/// Value a case: the best action, its physical ledger and destination flexibility.
#[pyfunction]
fn evaluate(case_json: &str) -> PyResult<String> {
    let case: CaseSpec = serde_json::from_str(case_json).map_err(failure)?;
    let evaluation = case.evaluate().map_err(failure)?;
    serde_json::to_string(&evaluation).map_err(failure)
}

/// Report the decision at the current state without the flexibility comparison.
#[pyfunction]
fn decide(case_json: &str) -> PyResult<String> {
    let case: CaseSpec = serde_json::from_str(case_json).map_err(failure)?;
    let decision = case.decide().map_err(failure)?;
    serde_json::to_string(&decision).map_err(failure)
}

/// Value one more mole of boil-off at the current state, in money per mole.
#[pyfunction]
fn marginal_bog_value(case_json: &str) -> PyResult<f64> {
    let case: CaseSpec = serde_json::from_str(case_json).map_err(failure)?;
    case.marginal_bog_value().map_err(failure)
}

#[pyclass]
struct VoyageSession {
    inner: Voyage,
}

#[pymethods]
impl VoyageSession {
    #[new]
    fn new(start_json: &str) -> PyResult<Self> {
        let start: VoyageStart = serde_json::from_str(start_json).map_err(failure)?;
        Ok(Self {
            inner: Voyage::new(start).map_err(failure)?,
        })
    }

    fn advance(&mut self, ticks: u32) -> PyResult<String> {
        let snapshot = self.inner.advance(ticks).map_err(failure)?;
        serde_json::to_string(&snapshot).map_err(failure)
    }

    fn choose(&mut self, action_json: &str) -> PyResult<String> {
        let action: Action = serde_json::from_str(action_json).map_err(failure)?;
        let snapshot = self.inner.choose(action).map_err(failure)?;
        serde_json::to_string(&snapshot).map_err(failure)
    }

    fn value(&mut self) -> PyResult<String> {
        let snapshot = self.inner.value().map_err(failure)?;
        serde_json::to_string(&snapshot).map_err(failure)
    }

    fn snapshot(&self) -> PyResult<String> {
        let snapshot = self.inner.snapshot().map_err(failure)?;
        serde_json::to_string(&snapshot).map_err(failure)
    }
}

#[pymodule]
fn _justin(module: &Bound<'_, PyModule>) -> PyResult<()> {
    module.add_function(wrap_pyfunction!(evaluate, module)?)?;
    module.add_function(wrap_pyfunction!(decide, module)?)?;
    module.add_function(wrap_pyfunction!(marginal_bog_value, module)?)?;
    module.add_class::<VoyageSession>()?;
    Ok(())
}
