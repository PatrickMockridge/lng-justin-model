use justin_core::CaseSpec;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let path = std::env::args().nth(1).expect("a case path");
    let text = std::fs::read_to_string(path)?;
    let case: CaseSpec = serde_json::from_str(&text)?;
    let evaluation = case.evaluate()?;
    println!("{}", serde_json::to_string_pretty(&evaluation)?);
    Ok(())
}
