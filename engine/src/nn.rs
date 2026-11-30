//! Loads the ONNX model exported by `python/export_onnx.py` and runs
//! inference for a single `State`, for use as the `Evaluator` in `pmcts`.

use crate::{encode_state, State, ACTION_SPACE, BOARD, IN_CHANNELS};
use ort::environment::Environment;
use ort::session::{builder::GraphOptimizationLevel, Session};
use ort::value::Tensor;
use std::cell::RefCell;
use std::sync::OnceLock;

// `ort` allows only one `Environment` per process, but arena/iterate load
// several models (champion + candidate), so this is a process-wide singleton
// rather than something each `OnnxEvaluator` creates for itself.
static ENVIRONMENT: OnceLock<Environment> = OnceLock::new();

fn environment() -> &'static Environment {
    ENVIRONMENT.get_or_init(|| ort::init().build().expect("failed to init ort environment"))
}

pub struct OnnxEvaluator {
    // `Session::run` needs `&mut self`, but `pmcts::Evaluator::evaluate` takes
    // `&self` (MCTS nodes don't own their evaluator mutably); interior
    // mutability keeps the trait simple.
    session: RefCell<Session>,
}

impl OnnxEvaluator {
    pub fn new(model_path: &str) -> ort::Result<Self> {
        let session = Session::builder(environment())?
            .with_optimization_level(GraphOptimizationLevel::Level3)?
            .commit_from_file(model_path)?;
        Ok(Self {
            session: RefCell::new(session),
        })
    }

    /// Returns (policy logits over the full fixed action space, value in [-1, 1]
    /// from the perspective of the state's current player to move).
    pub fn infer(&self, state: &State) -> ort::Result<(Vec<f32>, f32)> {
        let input = encode_state(state);
        let tensor = Tensor::from_array(([1usize, IN_CHANNELS, BOARD, BOARD], input))?;
        let mut session = self.session.borrow_mut();
        let outputs = session.run(ort::inputs!["board" => tensor])?;

        let (_, policy_data) = outputs["policy_logits"].try_extract_tensor::<f32>()?;
        let (_, value_data) = outputs["value"].try_extract_tensor::<f32>()?;

        let policy: Vec<f32> = policy_data.to_vec();
        debug_assert_eq!(policy.len(), ACTION_SPACE);
        let value = value_data[0];
        Ok((policy, value))
    }
}

impl crate::pmcts::Evaluator for OnnxEvaluator {
    fn evaluate(&self, state: &State) -> (Vec<f32>, f32) {
        self.infer(state).expect("onnx inference failed")
    }
}
