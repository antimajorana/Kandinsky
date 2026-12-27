//! Reuse the vault property checker with the narrower constraints of one Base.
use super::BaseFile;
use crate::api::{BaseField, PropertyKind, PropertySpec};
use crate::{properties_audit, Error, Result};
use serde_yaml::Value;
use std::collections::HashSet;

pub fn read(src: &str) -> Result<Vec<BaseField>> {
    let base: BaseFile = serde_yaml::from_str(src).map_err(|e| Error::BadRequest(e.to_string()))?;
    check_fields(&base.form)?;
    Ok(base.form)
}

pub(super) fn check_fields(fields: &[BaseField]) -> Result<()> {
    let mut keys = HashSet::new();
    for f in fields {
        let key = crate::frontmatter::plain_key(&f.key)?;
        if key != f.key
            || !keys.insert(key)
            || key.starts_with("file.")
            || key.starts_with("formula.")
            || matches!(key, "__proto__" | "constructor" | "prototype" | "locked")
        {
            return Err(Error::BadRequest(format!("Invalid or duplicate field {key}")));
        }
        if matches!(f.kind, PropertyKind::Enum | PropertyKind::Status)
            && (f.choices.is_empty() || f.choices.iter().any(|s| s.trim().is_empty()))
        {
            return Err(Error::BadRequest(format!("Add choices for {key}")));
        }
    }
    Ok(())
}

pub fn validate(fields: &[BaseField], key: &str, value: &Value) -> Result<()> {
    let Some(f) = fields.iter().find(|f| f.key == key) else { return Ok(()) };
    if f.required && properties_audit::is_empty_yaml(value) {
        return Err(Error::BadRequest(format!("{key} is required")));
    }
    let spec = PropertySpec {
        kind: f.kind,
        values: f.choices.clone(),
        suggest: vec![],
        description: String::new(),
        format: String::new(),
        groups: None,
        prefix: None,
        padding: None,
    };
    if matches!(f.kind, PropertyKind::Status | PropertyKind::Enum)
        && !properties_audit::is_empty_yaml(value)
        && !value.as_str().is_some_and(|s| f.choices.iter().any(|c| c == s))
    {
        return Err(Error::BadRequest(format!("{key} must be one of {}", f.choices.join(", "))));
    }
    properties_audit::validate_property_value(&spec, value).map_err(|e| Error::BadRequest(format!("{key}: {e}")))
}

pub(super) fn submit(
    fields: &[BaseField],
    mut text: String,
    data: Option<&serde_json::Map<String, serde_json::Value>>,
) -> Result<String> {
    check_fields(fields)?;
    if let Some(data) = data {
        for (key, val) in data {
            if !fields.iter().any(|f| &f.key == key) {
                return Err(Error::BadRequest(format!("Unknown form field {key}")));
            }
            let value = serde_yaml::to_value(val).map_err(|e| Error::BadRequest(e.to_string()))?;
            text = crate::frontmatter::set_property(&text, key, &value);
        }
    }
    if !fields.is_empty() {
        let props = crate::links::frontmatter(&text);
        for f in fields {
            validate(fields, &f.key, props.get(&f.key).unwrap_or(&Value::Null))?;
        }
    }
    Ok(text)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn validates_rendered_fields_and_choices_before_creating_a_file() {
        let src = "form: [{key: phase, kind: enum, required: true, choices: [Draft, Ready]}]\nviews: [{type: table}]";
        let fields = read(src).unwrap();
        assert!(submit(&fields, String::new(), None).is_err());
        assert!(submit(&fields, "---\nphase: Invalid\n---\n".into(), None).is_err());
        let data = serde_json::json!({"phase": "Ready"});
        let note = submit(&fields, "# Trial\n".into(), data.as_object()).unwrap();
        assert!(note.contains("phase: Ready") && note.contains("# Trial"));
        assert!(check_fields(&[fields[0].clone(), fields[0].clone()]).is_err());
    }
}
