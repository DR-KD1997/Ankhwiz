//! One entry point for every shell. A call is a JSON object with a `cmd`,
//! the current time (`now`, in milliseconds) and the device's offset from
//! UTC (`tz`, in minutes); the answer is `{"ok": …}` or `{"err": "…"}`.

use crate::ai::{self, AiRequest, Message, Provider};
use crate::model::{CardState, Clock, Deck, DeckOptions, Outcome, Progress, RawNote, Streak};
use crate::session::{self, QueueItem};
use crate::split::{self, BuildOptions};
use crate::text::accepted_answers;
use crate::{anki, cards, distract, edit, occlusion, rng, sample, stages, testout, text};
use serde::de::DeserializeOwned;
use serde_json::value::RawValue;
use serde_json::{json, Value};
use std::cell::RefCell;
use std::rc::Rc;

pub const VERSION: &str = env!("CARGO_PKG_VERSION");

fn arg<T: DeserializeOwned>(v: &Value, name: &str) -> Result<T, String> {
    serde_json::from_value(v.get(name).cloned().unwrap_or(Value::Null)).map_err(|e| format!("bad `{name}`: {e}"))
}

fn opt<T: DeserializeOwned + Default>(v: &Value, name: &str) -> T {
    v.get(name).cloned().and_then(|x| serde_json::from_value(x).ok()).unwrap_or_default()
}

// ---------- reading decks and progress once ----------
//
// Most calls carry a whole deck and its progress, which for a large deck is
// megabytes of JSON. The core keeps the last few it read, with their exact
// text, and reuses one when the same text arrives again: any change to a deck
// changes its text, so a kept deck is never stale.

const KEEP: usize = 3;

struct Kept<T> {
    text: String,
    value: Rc<T>,
}

thread_local! {
    static DECKS: RefCell<Vec<Kept<Deck>>> = const { RefCell::new(Vec::new()) };
    static PROGRESS: RefCell<Vec<Kept<Progress>>> = const { RefCell::new(Vec::new()) };
    /// Decks and progress the interface loaded once and now names by slot
    /// (`deckRef`, `progressRef`), so big decks are not sent with every call.
    /// Progress is then kept up to date one card at a time (`patchProgress`).
    static RESIDENT_DECKS: RefCell<std::collections::HashMap<String, Rc<Deck>>> = RefCell::new(std::collections::HashMap::new());
    static RESIDENT_PROGRESS: RefCell<std::collections::HashMap<String, Rc<Progress>>> = RefCell::new(std::collections::HashMap::new());
}

/// The interface checks for this at the start of an error to load the slot again.
const NOT_LOADED: &str = "not-loaded:";

fn kept<T: DeserializeOwned>(store: &'static std::thread::LocalKey<RefCell<Vec<Kept<T>>>>, text: &str) -> Result<Rc<T>, serde_json::Error> {
    if let Some(hit) = store.with(|s| {
        let mut s = s.borrow_mut();
        let i = s.iter().position(|k| k.text == text)?;
        let k = s.remove(i);
        let value = k.value.clone();
        s.insert(0, k);
        Some(value)
    }) {
        return Ok(hit);
    }
    let value = Rc::new(serde_json::from_str::<T>(text)?);
    store.with(|s| {
        let mut s = s.borrow_mut();
        s.insert(0, Kept { text: text.to_string(), value: value.clone() });
        s.truncate(KEEP);
    });
    Ok(value)
}

/// The arguments of one call: big ones (`deck`, `progress`) kept as text until
/// needed, the rest as ordinary JSON values.
struct Call<'a> {
    raw: &'a serde_json::Map<String, Value>,
    deck: Option<&'a RawValue>,
    progress: Option<&'a RawValue>,
}

impl Call<'_> {
    fn slot(&self, name: &str) -> Option<&str> {
        self.raw.get(name).and_then(Value::as_str)
    }
    fn deck(&self) -> Result<Rc<Deck>, String> {
        if let Some(slot) = self.slot("deckRef") {
            return RESIDENT_DECKS.with(|d| d.borrow().get(slot).cloned()).ok_or_else(|| format!("{NOT_LOADED}deck:{slot}"));
        }
        let text = self.deck.map(RawValue::get).unwrap_or("null");
        kept(&DECKS, text).map_err(|e| format!("bad `deck`: {e}"))
    }
    /// Missing or unreadable progress counts as none, as before.
    fn progress(&self) -> Rc<Progress> {
        if let Some(slot) = self.slot("progressRef") {
            return RESIDENT_PROGRESS.with(|p| p.borrow().get(slot).cloned()).unwrap_or_default();
        }
        match self.progress {
            Some(raw) => kept(&PROGRESS, raw.get()).unwrap_or_default(),
            None => Rc::default(),
        }
    }
    /// Like `progress`, but says when a named slot was never loaded.
    fn checked_progress(&self) -> Result<(), String> {
        match self.slot("progressRef") {
            Some(slot) if !RESIDENT_PROGRESS.with(|p| p.borrow().contains_key(slot)) => Err(format!("{NOT_LOADED}progress:{slot}")),
            _ => Ok(()),
        }
    }
    fn owned_deck(&self) -> Result<Deck, String> {
        Ok((*self.deck()?).clone())
    }
}

fn out<T: serde::Serialize>(value: T) -> Result<Value, String> {
    serde_json::to_value(value).map_err(|e| e.to_string())
}

fn run(c: &Call) -> Result<Value, String> {
    c.checked_progress()?;
    let v = &Value::Object(c.raw.clone());
    let cmd = v.get("cmd").and_then(Value::as_str).ok_or("missing `cmd`")?;
    let clock = Clock::new(opt::<f64>(v, "now"), opt::<f64>(v, "tz"));
    match cmd {
        "version" => out(VERSION),

        // ----- decks kept in the core -----
        "loadDeck" => {
            let deck: Deck = serde_json::from_str(c.deck.map(RawValue::get).unwrap_or("null")).map_err(|e| format!("bad `deck`: {e}"))?;
            let slot: String = arg(v, "slot")?;
            RESIDENT_DECKS.with(|d| d.borrow_mut().insert(slot, Rc::new(deck)));
            out(true)
        }
        "loadProgress" => {
            let progress: Progress = match c.progress {
                Some(raw) => serde_json::from_str(raw.get()).map_err(|e| format!("bad `progress`: {e}"))?,
                None => Progress::default(),
            };
            let slot: String = arg(v, "slot")?;
            RESIDENT_PROGRESS.with(|p| p.borrow_mut().insert(slot, Rc::new(progress)));
            out(true)
        }
        "patchProgress" => {
            let slot: String = arg(v, "slot")?;
            let cards: std::collections::HashMap<String, Option<CardState>> = arg(v, "cards")?;
            RESIDENT_PROGRESS.with(|p| {
                let mut p = p.borrow_mut();
                let Some(entry) = p.get_mut(&slot) else { return Err(format!("{NOT_LOADED}progress:{slot}")) };
                let progress = Rc::make_mut(entry);
                for (id, card) in cards {
                    match card {
                        Some(card) => {
                            progress.insert(id, card);
                        }
                        None => {
                            progress.remove(&id);
                        }
                    }
                }
                Ok(())
            })?;
            out(true)
        }
        // A kept deck whose settings changed, without sending all its cards again.
        "patchDeck" => {
            let slot: String = arg(v, "slot")?;
            RESIDENT_DECKS.with(|d| {
                let mut d = d.borrow_mut();
                let Some(entry) = d.get_mut(&slot) else { return Err(format!("{NOT_LOADED}deck:{slot}")) };
                let deck = Rc::make_mut(entry);
                if v.get("options").is_some() {
                    deck.options = arg(v, "options")?;
                }
                if v.get("strictAccents").is_some() {
                    deck.strict_accents = arg(v, "strictAccents")?;
                }
                if v.get("anki").is_some() {
                    deck.anki = arg(v, "anki")?;
                }
                if v.get("links").is_some() {
                    deck.links = arg(v, "links")?;
                }
                Ok(())
            })?;
            out(true)
        }
        "dropSlot" => {
            let slot: String = arg(v, "slot")?;
            RESIDENT_DECKS.with(|d| d.borrow_mut().remove(&slot));
            RESIDENT_PROGRESS.with(|p| p.borrow_mut().remove(&slot));
            out(true)
        }
        "seed" => {
            rng::seed(opt::<f64>(v, "seed") as u64 ^ (clock.now as u64).rotate_left(21));
            out(true)
        }
        "limits" => out(json!({
            "minLesson": split::MIN_LESSON, "maxLesson": split::MAX_LESSON, "defaultLesson": split::DEFAULT_LESSON,
            "reviewFirstAt": session::REVIEW_FIRST_AT,
            "stageNames": (1..=5).map(stages::stage_name).collect::<Vec<_>>(),
        })),

        // ----- answers -----
        "liveFeedback" => out(text::live_feedback(&opt::<String>(v, "typed"), &arg::<Vec<String>>(v, "accepted")?, opt(v, "strict")).as_str()),
        "checkAnswer" => out(text::check_answer(&opt::<String>(v, "typed"), &arg::<Vec<String>>(v, "accepted")?, opt(v, "strict")).as_str()),

        // ----- decks -----
        "sampleDeck" => out(sample::sample_deck(clock.now)),
        "buildDeck" => out(split::build_deck(&arg::<String>(v, "name")?, &arg::<Vec<RawNote>>(v, "rows")?, &opt::<BuildOptions>(v, "options"), clock.now)),
        "resplit" => out(split::resplit(&*c.deck()?, &*c.progress(), arg(v, "lessonSize")?)),
        "addNotes" => {
            let mut deck: Deck = c.owned_deck()?;
            let ids = split::add_notes(&mut deck, &arg::<String>(v, "unit")?, &arg::<Vec<RawNote>>(v, "rows")?, opt(v, "ai"));
            out(json!({ "deck": deck, "noteIds": ids }))
        }
        "lessonTags" => {
            let deck = c.deck()?;
            let tags: std::collections::BTreeMap<&String, String> =
                deck.notes.keys().filter_map(|id| Some((id, split::lesson_tag(&deck, id)?))).collect();
            out(tags)
        }
        "deckView" => out(session::deck_view(&*c.deck()?, &*c.progress(), clock)),
        "noteLessons" => out(distract::index_deck(&*c.deck()?).lesson_of),
        "deckStats" => out(session::deck_stats(&*c.deck()?, &*c.progress(), clock)),
        "defaultOptions" => out(DeckOptions::default()),
        "applyEdits" => {
            let mut deck: Deck = c.owned_deck()?;
            let done = edit::apply(&mut deck, &arg::<Vec<edit::Edit>>(v, "edits")?, opt(v, "ai"));
            out(json!({ "deck": deck, "added": done.added, "removed": done.removed, "skipped": done.skipped }))
        }
        // Progress entries whose card no longer exists (deleted notes, a direction switched off) are kept,
        // so switching back restores them; this lists the cards of a note for the editor.
        "noteCards" => {
            let deck = c.deck()?;
            let id: String = arg(v, "noteId")?;
            out(deck.notes.get(&id).map(|n| cards::cards_of(&deck, n)).unwrap_or_default())
        }
        "clozeNumbers" => out(cards::cloze_numbers(&opt::<String>(v, "text"))),
        "clozeFull" => out(cards::cloze_full(&opt::<String>(v, "text"))),
        "ankiImport" => {
            let (deck, progress) = anki::build_with_progress(&arg::<String>(v, "name")?, &arg::<Vec<RawNote>>(v, "rows")?, &opt::<BuildOptions>(v, "options"), opt(v, "crt"), clock);
            out(json!({ "deck": deck, "progress": progress }))
        }
        "parseOcclusion" => out(occlusion::parse(&opt::<String>(v, "field"), &opt::<String>(v, "image"))),
        "testOutQuestions" => out(testout::questions(&*c.deck()?, &arg::<String>(v, "unitId")?)),
        // Everything the lesson path shows, in one call: the deck view and the units that can be tested out of.
        "pathView" => {
            let (deck, progress) = (c.deck()?, c.progress());
            let testable: Vec<&String> = deck.units.iter().filter(|u| testout::can_test_out(&deck, &progress, &u.id)).map(|u| &u.id).collect();
            out(json!({ "view": session::deck_view(&deck, &progress, clock), "testable": testable }))
        }
        "canTestOut" => out(testout::can_test_out(&*c.deck()?, &*c.progress(), &arg::<String>(v, "unitId")?)),
        "testOutApply" => out(testout::apply(&*c.deck()?, &*c.progress(), &arg::<String>(v, "unitId")?, &arg::<Vec<testout::Answer>>(v, "answers")?, clock)),
        "ankiExport" => out(anki::export(&*c.deck()?, &*c.progress(), opt(v, "withProgress"), clock)),

        // ----- sessions -----
        "lessonQueue" => out(session::build_lesson_queue(&*c.deck()?, &*c.progress(), &arg::<String>(v, "lessonId")?, clock)),
        "reviewQueue" => out(session::build_review_queue(&*c.deck()?, &*c.progress(), clock)),
        "practiceQueue" => out(session::build_practice_queue(&*c.deck()?, &*c.progress(), &opt::<String>(v, "mode"), &opt::<String>(v, "unitId"))),
        "exercise" => out(session::make_exercise(&*c.deck()?, &*c.progress(), &arg::<String>(v, "cardId")?, opt(v, "justMet"))),
        "requeue" => out(session::requeue(&arg::<Vec<QueueItem>>(v, "queue")?, arg(v, "index")?, &arg::<String>(v, "cardId")?)),
        "introduce" => out(stages::introduce(clock)),
        "grade" => {
            let card: Option<CardState> = opt(v, "card");
            let card = card.unwrap_or_else(|| stages::introduce(clock));
            let options: DeckOptions = opt(v, "options");
            let a = stages::apply_with(&card, &arg::<Outcome>(v, "outcome")?, clock, opt::<f64>(v, "answerLength") as usize, &options);
            out(json!({ "card": a.card, "grade": a.grade.as_str(), "promoted": a.promoted, "demoted": a.demoted }))
        }
        "fitFsrs" => out(crate::fit::fit(&*c.progress(), clock.day())),
        "streakAfter" => out(session::streak_after(&opt::<Streak>(v, "streak"), clock)),
        "currentStreak" => out(session::current_streak(&opt::<Streak>(v, "streak"), clock)),
        "today" => out(clock.day()),

        // ----- AI -----
        "aiPresets" => out(ai::presets()),
        "aiRequest" => {
            let deck = c.deck()?;
            let task: String = arg(v, "task")?;
            let s = |name: &str| opt::<String>(v, name);
            let n = |name: &str, default: usize| v.get(name).and_then(Value::as_u64).map(|x| x as usize).unwrap_or(default);
            out(match task.as_str() {
                "cards" => ai::cards_request(&deck, &s("source"), &s("topic"), n("count", 10)),
                "lessons" => ai::lessons_request(&deck),
                "improve" => ai::improve_request(&deck, &arg::<Vec<String>>(v, "noteIds")?),
                "explain" => ai::explain_request(&deck, &s("noteId"), &s("given")),
                "lookup" => ai::lookup_request(&deck, &s("word"), &s("sentence"), &s("lang")),
                "chat" => ai::chat_request(&deck, &opt::<Vec<Message>>(v, "history"), &s("question")),
                "challenge" => ai::challenge_request(&deck, &*c.progress(), n("count", 5)),
                "grade" => ai::grade_request(&deck, &s("noteId"), &s("given")),
                "reading" => ai::reading_request(&deck, &s("topic"), &s("passage"), n("count", 4)),
                "edit" => ai::edit_request(&deck, &s("scope"), &s("instruction")),
                "story" => ai::story_request(&deck, &opt::<Vec<String>>(v, "known"), n("count", 3), &s("about"), &s("level")),
                "outline" => ai::outline_request(&deck, &opt::<Vec<ai::SourceBrief>>(v, "sources"), &opt::<ai::BuildGoal>(v, "goal")),
                "sourceCards" => ai::source_cards_request(&deck, &s("lesson"), &s("kind"), n("count", 12), &s("passages"), &opt::<ai::CardStyle>(v, "style")),
                "linkAnswers" => ai::link_answers_request(&deck, &arg::<Vec<String>>(v, "noteIds")?),
                "contrast" => ai::contrast_request(&deck, &arg::<Vec<Vec<String>>>(v, "groups")?),
                "judge" => ai::judge_request(&deck, &s("cardId"), &s("given")),
                "similar" => ai::similar_request(&deck, &s("noteId"), &arg::<Vec<String>>(v, "candidates")?),
                "place" => ai::place_request(&deck, &opt::<Vec<String>>(v, "existing")),
                "furigana" => ai::furigana_request(&deck, &arg::<Vec<String>>(v, "noteIds")?),
                other => return Err(format!("unknown AI task `{other}`")),
            })
        }
        "aiHttp" => out(ai::http_request(&arg::<Provider>(v, "provider")?, &arg::<AiRequest>(v, "request")?)?),
        "aiModelsHttp" => out(ai::models_request(&arg::<Provider>(v, "provider")?)?),
        "aiModels" => out(ai::models_reply(opt::<f64>(v, "status") as u16, &opt::<String>(v, "body"))?),
        "aiModelList" => out(ai::model_list(opt::<f64>(v, "status") as u16, &opt::<String>(v, "body"))?),
        "aiReply" => {
            let text = ai::chat_reply(opt::<f64>(v, "status") as u16, &opt::<String>(v, "body"))?;
            let task: String = arg(v, "task")?;
            match task.as_str() {
                "explain" | "chat" | "lookup" | "text" => out(text),
                "object" => out(ai::extract_json(&text)?),
                "challenge" => out(ai::parse_challenge(&text)?),
                "grade" => out(ai::parse_grade(&text)?),
                "reading" | "story" => out(ai::parse_reading(&text, &opt::<String>(v, "passage"))?),
                "outline" => out(ai::parse_outline(&text)?),
                "sourceCards" => out(ai::parse_source_cards(&*c.deck()?, &text)?),
                "edit" => out(ai::parse_edits(&*c.deck()?, &opt::<String>(v, "scope"), &text)?),
                "cards" => out(ai::parse_cards(&*c.deck()?, &text)?),
                "lessons" => out(ai::parse_lessons(&*c.deck()?, &text)?),
                "improve" => out(ai::parse_improve(&*c.deck()?, &arg::<Vec<String>>(v, "noteIds")?, &text)?),
                "linkAnswers" => out(ai::parse_link_answers(&*c.deck()?, &arg::<Vec<String>>(v, "noteIds")?, &text)?),
                "contrast" => out(ai::parse_contrast(&text, arg::<Vec<Vec<String>>>(v, "groups")?.len())?),
                "judge" => out(ai::parse_grade(&text)?),
                "similar" => out(ai::parse_similar(&arg::<Vec<String>>(v, "candidates")?, &text)?),
                "place" => out(ai::parse_place(&text)?),
                "furigana" => out(ai::parse_furigana(&*c.deck()?, &arg::<Vec<String>>(v, "noteIds")?, &text)?),
                other => Err(format!("unknown AI task `{other}`")),
            }
        }
        "accepted" => out(accepted_answers(&arg::<String>(v, "back")?, &opt::<Vec<String>>(v, "alts"))),
        other => Err(format!("unknown command `{other}`")),
    }
}

/// Run one call. Never panics on bad input: errors come back as `{"err": …}`.
pub fn call(input: &str) -> String {
    let result = serde_json::from_str::<std::collections::HashMap<&str, &RawValue>>(input)
        .map_err(|e| format!("bad call: {e}"))
        .and_then(|fields| {
            let mut raw = serde_json::Map::new();
            for (k, val) in fields.iter() {
                if *k != "deck" && *k != "progress" {
                    raw.insert(k.to_string(), serde_json::from_str::<Value>(val.get()).map_err(|e| format!("bad `{k}`: {e}"))?);
                }
            }
            run(&Call { raw: &raw, deck: fields.get("deck").copied(), progress: fields.get("progress").copied() })
        });
    match result {
        Ok(ok) => json!({ "ok": ok }).to_string(),
        Err(err) => json!({ "err": err }).to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ok(input: Value) -> Value {
        let reply: Value = serde_json::from_str(&call(&input.to_string())).unwrap();
        assert!(reply.get("err").is_none(), "{reply}");
        reply["ok"].clone()
    }

    #[test]
    fn a_resident_deck_answers_like_one_sent_in_full() {
        let now = 1_794_300_000_000.0f64;
        let deck = ok(json!({"cmd":"sampleDeck","now":now}));
        let lesson = deck["units"][0]["lessonIds"][0].clone();
        let card = deck["lessons"][lesson.as_str().unwrap()]["noteIds"][0].as_str().unwrap().to_string();
        let state = ok(json!({"cmd":"introduce","now":now}));
        let progress = json!({ card.clone(): state });
        let full = ok(json!({"cmd":"deckView","deck":deck,"progress":progress,"now":now,"tz":120}));
        // Named slots that were never loaded say so, so the interface can load them.
        let reply: Value = serde_json::from_str(&call(&json!({"cmd":"deckView","deckRef":"t1","progressRef":"t1","now":now}).to_string())).unwrap();
        assert!(reply["err"].as_str().unwrap().starts_with(NOT_LOADED));
        ok(json!({"cmd":"loadDeck","slot":"t1","deck":deck,"now":now}));
        ok(json!({"cmd":"loadProgress","slot":"t1","progress":{},"now":now}));
        ok(json!({"cmd":"patchProgress","slot":"t1","cards":{ card.clone(): state },"now":now}));
        let resident = ok(json!({"cmd":"deckView","deckRef":"t1","progressRef":"t1","now":now,"tz":120}));
        assert_eq!(full, resident);
        // Removing the card again matches no progress at all.
        ok(json!({"cmd":"patchProgress","slot":"t1","cards":{ card: null },"now":now}));
        let none = ok(json!({"cmd":"deckView","deck":deck,"progress":{},"now":now,"tz":120}));
        assert_eq!(none, ok(json!({"cmd":"deckView","deckRef":"t1","progressRef":"t1","now":now,"tz":120})));
        // Settings change in place, and the kept deck then answers like the changed one sent in full.
        let mut changed = deck.clone();
        changed["options"]["buildSentences"] = json!(false);
        changed["strictAccents"] = json!(true);
        ok(json!({"cmd":"patchDeck","slot":"t1","options":changed["options"],"strictAccents":true,"now":now}));
        let ex_full = ok(json!({"cmd":"lessonQueue","deck":changed,"progress":{},"lessonId":lesson,"now":now,"tz":120}));
        let ex_kept = ok(json!({"cmd":"lessonQueue","deckRef":"t1","progressRef":"t1","lessonId":lesson,"now":now,"tz":120}));
        assert_eq!(ex_full.as_array().unwrap().len(), ex_kept.as_array().unwrap().len());
        ok(json!({"cmd":"dropSlot","slot":"t1","now":now}));
    }

    #[test]
    fn a_lesson_runs_end_to_end_through_the_json_api() {
        let now = 1_794_300_000_000.0f64;
        ok(json!({"cmd":"seed","seed":42,"now":now}));
        let deck = ok(json!({"cmd":"sampleDeck","now":now}));
        let lesson = deck["units"][0]["lessonIds"][0].clone();
        let queue = ok(json!({"cmd":"lessonQueue","deck":deck,"progress":{},"lessonId":lesson,"now":now,"tz":120}));
        let mut progress = json!({});
        let mut graded = 0;
        for item in queue.as_array().unwrap() {
            let id = item["cardId"].as_str().unwrap();
            let ex = ok(json!({"cmd":"exercise","deck":deck,"progress":progress,"cardId":id,"now":now,"tz":120}));
            if ex["kind"] == "meet" {
                progress[id] = ok(json!({"cmd":"introduce","now":now,"tz":120}));
            } else {
                assert_eq!(ex["kind"], "choice");
                let r = ok(json!({"cmd":"grade","card":progress[id],"outcome":{"correct":true,"assisted":true,"ms":2000},"answerLength":9,"now":now,"tz":120}));
                progress[id] = r["card"].clone();
                graded += 1;
            }
        }
        assert_eq!(graded, 12);
        let view = ok(json!({"cmd":"deckView","deck":deck,"progress":progress,"now":now,"tz":120}));
        assert_eq!(view["introduced"], 6);
        assert_eq!(view["lessons"][lesson.as_str().unwrap()]["state"], "learned");
        assert_eq!(view["stages"][1], 6);
    }

    #[test]
    fn a_kept_deck_is_reused_only_while_its_text_is_unchanged() {
        let now = 1_794_300_000_000.0f64;
        let mut deck = ok(json!({"cmd":"sampleDeck","now":now}));
        let first = ok(json!({"cmd":"deckView","deck":deck,"progress":{},"now":now,"tz":120}));
        let again = ok(json!({"cmd":"deckView","deck":deck,"progress":{},"now":now,"tz":120}));
        assert_eq!(first, again);
        // A changed deck is read afresh: drop a lesson's notes and the total falls.
        let lesson = deck["units"][0]["lessonIds"][0].as_str().unwrap().to_string();
        let gone = deck["lessons"][&lesson]["noteIds"].as_array().unwrap().len();
        deck["lessons"][&lesson]["noteIds"] = json!([]);
        let changed = ok(json!({"cmd":"deckView","deck":deck,"progress":{},"now":now,"tz":120}));
        assert_eq!(changed["total"].as_u64().unwrap() + gone as u64, first["total"].as_u64().unwrap());
        // Progress too: a card met shows straight away.
        let id = deck["notes"].as_object().unwrap().keys().next().unwrap().clone();
        let card = ok(json!({"cmd":"introduce","now":now,"tz":120}));
        let met = ok(json!({"cmd":"deckView","deck":deck,"progress":{id: card},"now":now,"tz":120}));
        assert_eq!(met["introduced"], 1);
        // Calls without a deck still fail as before.
        let reply: Value = serde_json::from_str(&call(r#"{"cmd":"deckView"}"#)).unwrap();
        assert!(reply["err"].is_string());
    }

    #[test]
    fn bad_calls_report_an_error_instead_of_failing() {
        for input in ["not json", "{}", r#"{"cmd":"nope"}"#, r#"{"cmd":"exercise"}"#] {
            let reply: Value = serde_json::from_str(&call(input)).unwrap();
            assert!(reply["err"].is_string(), "{input}");
        }
    }

    #[test]
    fn an_ai_round_trip_goes_request_http_reply() {
        let deck = ok(json!({"cmd":"sampleDeck"}));
        let req = ok(json!({"cmd":"aiRequest","task":"challenge","deck":deck,"count":3}));
        let http = ok(json!({"cmd":"aiHttp","provider":{"baseUrl":"http://localhost:1234/v1","fastModel":"m"},"request":req}));
        assert_eq!(http["url"], "http://localhost:1234/v1/chat/completions");
        let content = r#"{"questions":[{"question":"Q","options":["a","b","c","d"],"answer":1,"why":"w"}]}"#;
        let body = json!({"choices":[{"message":{"content":content}}]}).to_string();
        let parsed = ok(json!({"cmd":"aiReply","task":"challenge","status":200,"body":body}));
        assert_eq!(parsed[0]["answer"], 1);
    }

    #[test]
    fn a_task_card_is_met_then_asked_its_own_way_and_corrections_keep_the_old_wording() {
        let rows = json!([{"front":"g","back":"9.8 m/s^2","task":{"kind":"value","value":"9.8","unit":"m/s^2"}},{"front":"b","back":"c"},{"front":"d","back":"e"}]);
        let deck = ok(json!({"cmd":"buildDeck","name":"P","rows":rows,"options":{},"now":0}));
        let id = deck["notes"].as_object().unwrap().values().find(|n| n["front"] == "g").unwrap()["id"].as_str().unwrap().to_string();
        let ask = |deck: &Value, progress: Value| ok(json!({"cmd":"exercise","deck":deck,"progress":progress,"cardId":id,"justMet":false,"now":0,"tz":0}));
        assert_eq!(ask(&deck, json!({}))["kind"], "meet");
        let card = ok(json!({"cmd":"introduce","now":0,"tz":0}));
        assert_eq!(ask(&deck, json!({ id.clone(): card.clone() }))["kind"], "task");
        let r = ok(json!({"cmd":"applyEdits","deck":deck,"edits":[{"op":"update","noteId":id,"back":"9.81 m/s^2","keepWas":{"who":"thoth","day":1}}],"ai":false}));
        let note = &r["deck"]["notes"][&id];
        assert_eq!(note["was"][0]["back"], "9.8 m/s^2");
        assert_eq!(note["task"]["kind"], "value");
        let r = ok(json!({"cmd":"applyEdits","deck":r["deck"],"edits":[{"op":"update","noteId":id,"task":""}],"ai":false}));
        assert!(r["deck"]["notes"][&id].get("task").is_none());
    }

    #[test]
    fn faster_replies_ask_for_less_and_a_plain_retry_leaves_it_out() {
        let req = json!({"task":"explain","messages":[{"role":"user","content":"x"}],"json":true,"strong":false,"temperature":0.3,"estimate":1});
        let body = |p: Value| -> Value { serde_json::from_str(ok(json!({"cmd":"aiHttp","provider":p,"request":req}))["body"].as_str().unwrap()).unwrap() };
        let fast = body(json!({"baseUrl":"https://openrouter.ai/api/v1","fastModel":"m","stream":true,"quickThink":true,"fastest":true}));
        assert_eq!(fast["stream"], true);
        assert_eq!(fast["reasoning"]["effort"], "minimal");
        assert_eq!(fast["provider"]["sort"], "latency");
        let plain = body(json!({"baseUrl":"https://openrouter.ai/api/v1","fastModel":"m","quickThink":true,"plain":true}));
        assert!(plain.get("reasoning").is_none() && plain.get("temperature").is_none() && plain.get("response_format").is_none());
        let list = json!({"data":[{"id":"a/b","name":"B","pricing":{"prompt":"0.000002","completion":"0.00001"},"architecture":{"input_modalities":["text","audio"],"output_modalities":["text"]}},{"id":"a/img","architecture":{"output_modalities":["image"]}}]}).to_string();
        let models = ok(json!({"cmd":"aiModelList","status":200,"body":list}));
        assert_eq!(models.as_array().unwrap().len(), 1);
        assert_eq!(models[0]["priceIn"], 2.0);
        assert_eq!(models[0]["priceOut"], 10.0);
        assert_eq!(models[0]["hears"], true);
    }
}
