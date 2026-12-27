//! A read-only, bounded check for one paper selected by the user. No library mutations.
use crate::net::Net;
use crate::refs::{norm_doi, Res};
use crate::remote::{enc, openalex_doi, parse_arxiv_versioned, parse_atom_entries, xml_all};
use serde_json::{json, Value};

fn work_id(s: &str) -> Option<&str> {
    let id = s.rsplit('/').next()?;
    (id.starts_with('W') && id.len() > 1 && id[1..].bytes().all(|c| c.is_ascii_digit())).then_some(id)
}

fn work(w: &Value, edge: &str) -> Option<Value> {
    let id = work_id(w["id"].as_str()?)?;
    let title = w["display_name"].as_str().or_else(|| w["title"].as_str())?;
    let authors: Vec<_> = w["authorships"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|a| a["author"]["display_name"].as_str())
        .take(6)
        .collect();
    Some(json!({"id": id, "title": title, "edge": edge, "doi": openalex_doi(w),
        "date":w["publication_date"], "authors":authors, "retracted":w["is_retracted"].as_bool().unwrap_or(false)}))
}

pub fn check(net: &dyn Net, kind: &str, query: &str, email: &str) -> Res<Vec<Value>> {
    let q = query.trim();
    if q.is_empty() || q.len() > 400 {
        return Err("Supply a query of up to 400 bytes".into());
    }
    if kind == "revision" {
        let (id, _) = parse_arxiv_versioned(q).ok_or("Enter an arXiv identifier")?;
        let url = format!("https://export.arxiv.org/api/query?id_list={}", enc(&id, "/"));
        let xml = net.text(&url)?;
        if !xml.contains("<feed") {
            return Err("Invalid arXiv feed".into());
        }
        let mut rows = vec![];
        for entry in xml_all(&xml, "entry") {
            let Some((id, version)) = xml_all(entry, "id").first().and_then(|u| parse_arxiv_versioned(u)) else {
                continue;
            };
            let Some((_, r)) = parse_atom_entries(&format!("<entry>{entry}</entry>")).pop() else { continue };
            let updated = xml_all(entry, "updated").first().map(|u| u.chars().take(10).collect::<String>());
            rows.push(json!({"id":id, "arxiv":id, "version":version, "title":r.title,
                "doi":r.doi, "date":updated.or(r.published), "authors":r.authors, "edge":kind}));
        }
        if rows.is_empty() {
            return Err("No matching arXiv record".into());
        }
        return Ok(rows);
    }
    let base = "https://api.openalex.org/works";
    let mail = if email.is_empty() { String::new() } else { format!("&mailto={}", enc(email, "")) };
    let mut rows = vec![];
    let fetch = |filter: &str| -> Res<Vec<Value>> {
        let data = net.json(&format!("{base}?per-page=25&{filter}{mail}"))?;
        data["results"].as_array().cloned().ok_or_else(|| "Invalid OpenAlex response".into())
    };
    match kind {
        "network" => {
            let key = if let Some(id) = work_id(q) {
                id.to_owned()
            } else {
                let doi = norm_doi(q);
                if !doi.starts_with("10.") || !doi.contains('/') {
                    return Err("Enter a DOI or OpenAlex work ID".into());
                }
                format!("doi:{}", enc(&doi, "/"))
            };
            let root = net.json(&format!("{base}/{key}?select=id,display_name,doi,publication_date,authorships,is_retracted,referenced_works,related_works{mail}"))?;
            let id = root["id"].as_str().and_then(work_id).ok_or("No matching OpenAlex work")?;
            rows.extend(work(&root, "seed"));
            for w in fetch(&format!("sort=publication_date:desc&filter=cites:{id}"))? {
                rows.extend(work(&w, "citing"));
            }
            let ids = |key: &str, n: usize| {
                root[key]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(|v| work_id(v.as_str()?))
                    .take(n)
                    .collect::<Vec<_>>()
            };
            let refs = ids("referenced_works", 15);
            let related = ids("related_works", 10);
            let all = refs.iter().chain(&related).copied().collect::<Vec<_>>().join("%7C");
            if !all.is_empty() {
                for w in fetch(&format!("filter=openalex_id:{all}"))? {
                    let Some(k) = w["id"].as_str().and_then(work_id) else { continue };
                    if refs.contains(&k) {
                        rows.extend(work(&w, "reference"));
                    } else if related.contains(&k) {
                        rows.extend(work(&w, "related"));
                    }
                }
            }
        }
        _ => return Err("Expected a citation network or arXiv revision".into()),
    }
    Ok(rows)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::net::fake::{Answer, Table};
    #[test]
    fn keeps_versions_and_citation_direction() {
        assert!(check(&Table::default(), "topic", "test", "").is_err());
        assert!(check(&Table::default(), "author", "example", "").is_err());
        let net = Table::default()
            .on(
                "https://export.arxiv.org/api/query?id_list=2401.12345",
                Answer::Text(
                    "<feed><entry><id>http://arxiv.org/abs/2401.12345v3</id><title>Example</title></entry></feed>"
                        .into(),
                ),
            )
            .on(
                "https://api.openalex.org/works/W1",
                Answer::Json(json!({"id":"W1","display_name":"Root","referenced_works":["W2"],"related_works":["W4"]})),
            )
            .on(
                "https://api.openalex.org/works?per-page=25&sort",
                Answer::Json(json!({"results":[{"id":"W3","display_name":"New"}]})),
            )
            .on(
                "https://api.openalex.org/works?per-page=25&filter",
                Answer::Json(
                    json!({"results":[{"id":"W2","display_name":"Old"},{"id":"W4","display_name":"Similar"}]}),
                ),
            );
        assert_eq!(check(&net, "revision", "2401.12345v1", "").unwrap()[0]["version"], "v3");
        let rows = check(&net, "network", "W1", "").unwrap();
        assert_eq!(
            rows.iter().map(|w| w["edge"].as_str().unwrap()).collect::<Vec<_>>(),
            ["seed", "citing", "reference", "related"]
        );
    }
}
