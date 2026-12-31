//! Data shapes. Field names are camelCase in JSON so the interface and saved
//! files read naturally.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

pub const DAY_MS: f64 = 86_400_000.0;

fn is_false(b: &bool) -> bool {
    !*b
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Note {
    pub id: String,
    /// What the learner is shown.
    pub front: String,
    /// The answer the learner must produce.
    pub back: String,
    /// Other answers that also count as correct.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub alts: Vec<String>,
    /// Hand-set wrong options; these take priority in multiple choice.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub wrong: Vec<String>,
    /// True when AI wrote or changed this note, so errors can be traced.
    #[serde(default, skip_serializing_if = "is_false")]
    pub ai: bool,
    /// Shown after answering: an example, a note, a mnemonic.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub extra: String,
    /// The learner's own labels (Anki tags), for filtering.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub labels: Vec<String>,
    /// Media files shown with the question, and with the answer.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub qmedia: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub amedia: Vec<String>,
    /// Fill-the-gap note: `front` holds text with {{c1::gaps}} and `back` is unused.
    #[serde(default, skip_serializing_if = "is_false")]
    pub cloze: bool,
    /// What an imported note looked like in Anki, kept so export can give it back unchanged.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub anki: Option<AnkiNote>,
    /// More question fields, shown under the question in smaller type.
    /// The first question field (`front`) is the one swapped with the answer
    /// when a deck is asked both ways.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub front_more: Vec<String>,
    /// More extra fields, shown after `extra`.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub extra_more: Vec<String>,
    /// The learner checks this card themselves: the answer is shown and they
    /// say how close they were. For cards the app cannot mark.
    #[serde(default, skip_serializing_if = "is_false")]
    pub self_check: bool,
    /// Never asked by building the answer from word tiles, even when the deck builds sentences.
    #[serde(default, skip_serializing_if = "is_false")]
    pub no_build: bool,
    /// Words read aloud in their own language, wherever they appear in the note.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub voices: Vec<VoiceMark>,
    /// A picture with hidden parts: one card per hidden part number.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub occlusion: Option<Occlusion>,
    /// Where the note's facts come from (a passage of a source the deck was
    /// built from). Kept as the app wrote it; the core only carries it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source: Option<serde_json::Value>,
    /// How this card is asked when it is more than a question and an answer:
    /// a value with units, steps in order, a timeline (see src/lib/tasks). The
    /// interface marks it; the core only carries it and says when it is due.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub task: Option<serde_json::Value>,
    /// Earlier wordings, newest first, kept when a doubted card is corrected.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub was: Vec<serde_json::Value>,
}

/// A picture with hidden parts (Anki: Image Occlusion).
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Occlusion {
    /// Media file name of the picture.
    pub image: String,
    pub shapes: Vec<Shape>,
    /// Hide every part while asking about one (Anki: "Hide all, guess one").
    /// Otherwise only the part asked about is hidden.
    #[serde(default)]
    pub hide_all: bool,
}

/// One hidden part. Positions are fractions of the picture's width and height.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Shape {
    /// Part number: shapes with the same number are asked together.
    pub ord: u32,
    /// rect, ellipse or polygon.
    pub kind: String,
    pub left: f64,
    pub top: f64,
    #[serde(default)]
    pub width: f64,
    #[serde(default)]
    pub height: f64,
    /// Polygon corners as fractions, x then y.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub points: Vec<[f64; 2]>,
    /// The name of the part. With names the app can ask and mark the part;
    /// without, the learner checks it themselves.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub label: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AnkiNote {
    pub guid: String,
    /// Note type id, a key of `Deck::anki.notetypes`.
    pub ntid: String,
    /// Every field as Anki stored it, with its markup.
    pub fields: Vec<String>,
    /// Question, answer and extra as first imported, to tell whether they were edited since.
    #[serde(default)]
    pub seen: Vec<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AnkiTemplate {
    pub name: String,
    pub qfmt: String,
    pub afmt: String,
}

/// An Anki note type, kept from import for export.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AnkiNotetype {
    pub id: String,
    pub name: String,
    /// True for Anki's cloze kind.
    #[serde(default)]
    pub cloze: bool,
    pub fields: Vec<String>,
    pub templates: Vec<AnkiTemplate>,
    #[serde(default)]
    pub css: String,
    /// Which fields became question, answer and extra.
    pub question: usize,
    pub answer: usize,
    #[serde(default)]
    pub extra: Option<usize>,
    /// More fields shown with the question, and after the extra.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub question_more: Vec<usize>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub extra_more: Vec<usize>,
    /// Anki's Image Occlusion kind.
    #[serde(default, skip_serializing_if = "is_false")]
    pub occlusion: bool,
    /// Ask this type's cards both ways. Unset: follow the deck's Ask both ways
    /// (decks from before 0.4.1 had one setting for every card).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub both_ways: Option<bool>,
    /// Show the type's own card layout (its templates and styling) with the
    /// answer, as well as Ankhwiz's plain one.
    #[serde(default, skip_serializing_if = "is_false")]
    pub show_layout: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AnkiDeck {
    #[serde(default)]
    pub notetypes: BTreeMap<String, AnkiNotetype>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Look {
    /// Text size: s, m or l.
    pub size: String,
    /// default, serif, rounded or mono.
    pub font: String,
    /// Force right-to-left text (otherwise each text picks its own direction).
    pub rtl: bool,
    /// Show Extra before answering, as a hint.
    pub hint_extra: bool,
    /// Language for reading the question field aloud, such as es-ES. Empty: the device's own.
    pub lang: String,
    /// Language for the answer field, when it differs from the question's. Empty: the same.
    #[serde(default)]
    pub lang_back: String,
    /// Reading aloud: "on" shows a speaker button by the question and the
    /// answer (and lets Settings read them by itself); "off" hides them.
    /// Decks from before 0.4.1 may say "question" or "answer", meaning on.
    pub speak: String,
    /// Words in quotes are read in this language (usually the one being
    /// learned); the rest of the field in its own. Empty: off.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub quote_lang: String,
    /// With reading aloud on: read the question side, and the answer side.
    /// Both are on unless the learner turns one off.
    pub speak_question: bool,
    pub speak_answer: bool,
    /// Pictures with the question and the extra fields: "center" (the default) or "left".
    pub pictures: String,
    /// Furigana over kanji: "fade" (shown over words still being learned),
    /// "always", "tap" (hidden until tapped) or "never". Empty: not chosen
    /// yet, shown like "always".
    #[serde(skip_serializing_if = "String::is_empty")]
    pub furigana: String,
    /// Reading cards (the question's reading answered in kana): "off", "firm"
    /// (each met once its card's meaning reaches Firm recall) or "start"
    /// (learned alongside from the first lesson).
    pub reading_cards: String,
    /// What the two read-aloud boxes mean on reverse cards. Empty (the
    /// default): each box is its field's language, read wherever that field
    /// appears. "side": the first box reads what is asked and the second what
    /// is revealed, each still in its own field's language.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub reverse_read: String,
    /// The deck's own card styling, CSS only (no scripts or outside files).
    #[serde(skip_serializing_if = "String::is_empty")]
    pub card_css: String,
}

impl Default for Look {
    fn default() -> Self {
        Self {
            size: "m".into(),
            font: "default".into(),
            rtl: false,
            hint_extra: false,
            lang: String::new(),
            lang_back: String::new(),
            speak: "off".into(),
            quote_lang: String::new(),
            speak_question: true,
            speak_answer: true,
            pictures: "center".into(),
            furigana: String::new(),
            reading_cards: "off".into(),
            reverse_read: String::new(),
            card_css: String::new(),
        }
    }
}

/// Words in a note read aloud in another language, such as the Spanish in
/// "What does 'la manzana' mean?". From the card editor, or from Anki's
/// `<span lang>` and `[anki:tts]` markup.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct VoiceMark {
    pub text: String,
    pub lang: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct DeckOptions {
    /// New lessons to start per day; 0 means no limit. The goal can always be passed.
    pub new_lessons_per_day: u32,
    /// Reviews offered per day.
    pub review_cap: u32,
    /// Share of cards to remember at review time: higher means more reviews.
    pub retention: f64,
    /// Ask cards both ways: question to answer, and answer to question. Applies
    /// to cards made in Ankhwiz, and to Anki note types without a setting of their own.
    pub both_ways: bool,
    /// When a card's other-way-round twin is asked: `spread` (default: later in
    /// the same lesson, never close by), `nextDay` (met the day after, among
    /// reviews) or `together` (straight after, as before 0.5.0). Except for
    /// `together`, twins due on the same day are asked one per day.
    pub reverse_spacing: String,
    /// Answers of three words or more are built from word tiles in stages 1
    /// and 2, instead of picked from whole options.
    pub build_sentences: bool,
    /// Longest gap between reviews, in days.
    pub max_interval: u32,
    /// Separate days with a counted correct answer needed to leave stages 2, 3 and 4.
    pub stage_days: [usize; 3],
    pub look: Look,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fsrs: Option<FsrsFit>,
    /// The deck's subject profile ("languages", "maths"…); empty when not chosen.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub subject: String,
    /// Settings of the subject profile, kept as the interface wrote them.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub study: Option<serde_json::Value>,
}

impl Default for DeckOptions {
    fn default() -> Self {
        Self {
            new_lessons_per_day: 2,
            review_cap: 100,
            retention: 0.9,
            both_ways: false,
            reverse_spacing: "spread".into(),
            build_sentences: true,
            max_interval: 36500,
            stage_days: [2, 2, 2],
            look: Look::default(),
            fsrs: None,
            subject: String::new(),
            study: None,
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Lesson {
    pub id: String,
    pub name: String,
    pub note_ids: Vec<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Unit {
    pub id: String,
    pub name: String,
    pub lesson_ids: Vec<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ReadingQuestion {
    pub question: String,
    pub options: Vec<String>,
    /// Index of the correct option.
    pub answer: usize,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Reading {
    pub id: String,
    pub title: String,
    pub passage: String,
    pub questions: Vec<ReadingQuestion>,
    #[serde(default, skip_serializing_if = "is_false")]
    pub ai: bool,
    /// Best score so far, as correct answers.
    #[serde(default)]
    pub best: Option<usize>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Deck {
    pub id: String,
    pub name: String,
    /// Optional question wording; `{front}` is replaced by the note's front.
    #[serde(default)]
    pub prompt: Option<String>,
    pub notes: BTreeMap<String, Note>,
    pub lessons: BTreeMap<String, Lesson>,
    pub units: Vec<Unit>,
    pub lesson_size: usize,
    #[serde(default)]
    pub strict_accents: bool,
    #[serde(default)]
    pub created: f64,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub readings: Vec<Reading>,
    #[serde(default)]
    pub options: DeckOptions,
    /// Note types from an Anki import, kept for export.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub anki: Option<AnkiDeck>,
    /// Files and pages the deck was built from (their text is stored apart).
    /// Kept as the app wrote them; the core only carries them.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub sources: Vec<serde_json::Value>,
    /// How the deck was made (its subject kind, say), for the app.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub made: Option<serde_json::Value>,
    /// Cards whose answers mean the same, or nearly the same (see `links.rs`).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub links: Vec<AnswerLink>,
    /// Where the deck sits in the library (its subject and topic), for the app.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub place: Option<serde_json::Value>,
    /// What "Prepare for Ankhwiz" did and has waiting for review, for the app.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub prep: Option<serde_json::Value>,
}

/// Notes whose answers mean the same ("same": either answer counts on any of
/// their cards) or nearly the same ("close": not accepted for each other, but
/// never offered as wrong options against each other).
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AnswerLink {
    pub id: String,
    /// same or close.
    pub kind: String,
    /// Note ids, two or more.
    pub notes: Vec<String>,
    /// Who made the link: you, thoth or device.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub by: String,
    /// A short note on how the answers differ, shown side by side before the
    /// second of a close pair is met.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub note: String,
}

/// What the scheduler remembers about a card.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Memory {
    pub stability: f64,
    pub difficulty: f64,
    /// Day of the last review, as a local day number.
    pub last_day: i64,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CardState {
    pub stage: u8,
    /// Local day numbers with a counted correct answer at the current stage.
    #[serde(default)]
    pub ok_days: Vec<i64>,
    /// True after a wrong answer dropped the card a stage.
    #[serde(default)]
    pub demoted: bool,
    #[serde(default)]
    pub lapses: u32,
    #[serde(default)]
    pub reps: u32,
    /// When the card is next due, in milliseconds.
    pub due: f64,
    #[serde(default)]
    pub mem: Option<Memory>,
    /// "Stop asking this one" (Anki: suspend).
    #[serde(default, skip_serializing_if = "is_false")]
    pub suspended: bool,
    /// "Skip for today" (Anki: bury): the local day it was skipped.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub buried: Option<i64>,
    /// Local day the card was first met.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub added: Option<i64>,
    /// Recent answers, newest last.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub hist: Vec<Seen>,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
pub struct Seen {
    pub day: i64,
    pub ok: bool,
    /// Stage the card was at when answered.
    pub stage: u8,
    /// The scheduler's grade, 1 Again to 4 Easy (from 0.8.0; older entries have none).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub g: Option<u8>,
    /// Seconds taken to answer (from 0.8.0).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub s: Option<u16>,
}

/// Answers kept per card: enough for statistics and for fitting the scheduler.
pub const HISTORY: usize = 64;

/// Scheduler weights fitted to one person's answers in a deck (Statistics ›
/// Fit to me). Missing: the standard FSRS weights.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct FsrsFit {
    pub w: Vec<f64>,
    /// Typed answers the fit was made from.
    pub reviews: u32,
    /// Local day of the fit.
    pub day: i64,
    /// Average log loss of the standard and the fitted weights on those answers.
    pub loss_before: f64,
    pub loss_after: f64,
}

/// Progress for one deck: only introduced notes have an entry.
pub type Progress = BTreeMap<String, CardState>;

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Streak {
    pub count: u32,
    /// Local day number of the last finished session.
    pub last: Option<i64>,
    pub best: u32,
    /// Local days with a finished session, for the calendar.
    #[serde(default)]
    pub days: Vec<i64>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct State {
    #[serde(default)]
    pub decks: BTreeMap<String, Deck>,
    #[serde(default)]
    pub progress: BTreeMap<String, Progress>,
    #[serde(default)]
    pub streak: Streak,
}

/// The moment a call is made: time and the device's offset from UTC.
#[derive(Clone, Copy, Debug)]
pub struct Clock {
    /// Milliseconds since 1970 UTC.
    pub now: f64,
    /// Minutes east of UTC.
    pub tz: f64,
}

impl Clock {
    pub fn new(now: f64, tz: f64) -> Self {
        Self { now, tz }
    }

    fn local(&self) -> f64 {
        self.now + self.tz * 60_000.0
    }

    /// Local calendar day as a running number.
    pub fn day(&self) -> i64 {
        (self.local() / DAY_MS).floor() as i64
    }

    /// The first millisecond of a local day.
    pub fn start_of(&self, day: i64) -> f64 {
        day as f64 * DAY_MS - self.tz * 60_000.0
    }

    pub fn start_of_tomorrow(&self) -> f64 {
        self.start_of(self.day() + 1)
    }

    pub fn end_of_today(&self) -> f64 {
        self.start_of_tomorrow() - 1.0
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RawNote {
    pub front: String,
    pub back: String,
    #[serde(default)]
    pub alts: Vec<String>,
    /// Subdeck or tag used to group notes into units.
    #[serde(default)]
    pub group: Option<String>,
    #[serde(default)]
    pub extra: String,
    #[serde(default)]
    pub wrong: Vec<String>,
    #[serde(default)]
    pub labels: Vec<String>,
    #[serde(default)]
    pub qmedia: Vec<String>,
    #[serde(default)]
    pub amedia: Vec<String>,
    #[serde(default)]
    pub cloze: bool,
    #[serde(default)]
    pub anki: Option<AnkiNote>,
    /// Lesson name, when the note says which lesson it belongs to.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lesson: Option<String>,
    /// Scheduling of the note's cards in Anki, turned into progress on import.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub sched: Vec<AnkiSched>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub front_more: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub extra_more: Vec<String>,
    #[serde(default, skip_serializing_if = "is_false")]
    pub self_check: bool,
    #[serde(default, skip_serializing_if = "is_false")]
    pub no_build: bool,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub voices: Vec<VoiceMark>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub occlusion: Option<Occlusion>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source: Option<serde_json::Value>,
    /// How this card is asked when it is more than a question and an answer:
    /// a value with units, steps in order, a timeline (see src/lib/tasks). The
    /// interface marks it; the core only carries it and says when it is due.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub task: Option<serde_json::Value>,
}

/// One Anki card's scheduling, as stored in its collection.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct AnkiSched {
    pub ord: u32,
    /// 0 new, 1 learning, 2 review, 3 relearning.
    pub ctype: i32,
    /// -3/-2 buried, -1 suspended, 0 new, 1 learning, 2 review, 3 day learning.
    pub queue: i32,
    pub due: i64,
    pub ivl: i64,
    pub reps: u32,
    pub lapses: u32,
    /// The card's `data` column: FSRS memory and custom data, as JSON.
    pub data: String,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Outcome {
    pub correct: bool,
    /// Help was given: options visible, colour feedback, or a spelling retry.
    #[serde(default)]
    pub assisted: bool,
    /// Typed with colour feedback only: the text turned red at some point.
    #[serde(default)]
    pub saw_red: bool,
    /// Time taken to answer, in milliseconds.
    #[serde(default)]
    pub ms: f64,
    /// AI-graded free text may only count as Again or Good.
    #[serde(default)]
    pub ai_graded: bool,
}
