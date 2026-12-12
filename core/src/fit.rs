//! Fitting the FSRS weights to one person's answers in a deck.
//!
//! Each card's answer history is replayed with the scheduler's formulas, and
//! the weights are moved to make its predictions match what happened: the
//! chance of remembering a card on the day it came back, against whether the
//! answer was right. Only typed answers (stage 3 and up) are scored, because
//! picking from options is easier than recall and would make memory look
//! stronger than it is; every answer still moves the card's memory.
//!
//! The search is a plain gradient descent with numerical gradients, pulled
//! gently towards the standard weights so a small history cannot drag them far.

use crate::model::{FsrsFit, Progress};
use crate::schedule::fsrs::{self, W};
use serde::Serialize;

/// Typed answers needed before a fit is offered.
pub const NEEDED: u32 = 300;

/// Bounds for each weight, as in the FSRS optimiser. 17 and 18 are only used
/// by same-day steps, which Ankhwiz does not schedule, so they stay fixed.
const LO: [f64; 19] = [0.01, 0.01, 0.01, 0.01, 1.0, 0.001, 0.001, 0.001, 0.0, 0.0, 0.001, 0.001, 0.001, 0.001, 0.0, 0.0, 1.0, W[17], W[18]];
const HI: [f64; 19] = [100.0, 100.0, 100.0, 100.0, 10.0, 4.0, 4.0, 0.75, 4.5, 0.8, 3.5, 5.0, 0.25, 0.9, 4.0, 1.0, 6.0, W[17], W[18]];
const FREE: usize = 17;

#[derive(Clone, Copy)]
struct Answer {
    /// Days since the previous answer (0 for the first).
    elapsed: f64,
    rating: u8,
    /// Scored: a typed answer after at least a day.
    scored: bool,
    ok: bool,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct FitResult {
    /// Typed answers that can be scored.
    pub reviews: u32,
    pub needed: u32,
    pub enough: bool,
    /// The fit, when there was enough to fit on.
    pub fit: Option<FsrsFit>,
    /// Whether the fitted weights predict better than the standard ones.
    pub improved: bool,
}

fn histories(progress: &Progress) -> Vec<Vec<Answer>> {
    let mut out = Vec::new();
    for card in progress.values() {
        let mut seq: Vec<Answer> = Vec::new();
        let mut last_day: Option<i64> = None;
        for h in &card.hist {
            // One answer per day: the first of the day is the one that tests memory.
            if last_day == Some(h.day) {
                continue;
            }
            let elapsed = last_day.map(|d| (h.day - d).max(0) as f64).unwrap_or(0.0);
            let rating = h.g.unwrap_or(if h.ok { 3 } else { 1 }).clamp(1, 4);
            seq.push(Answer { elapsed, rating, scored: last_day.is_some() && h.stage >= 3 && elapsed >= 1.0, ok: h.ok });
            last_day = Some(h.day);
        }
        if seq.len() >= 2 {
            out.push(seq);
        }
    }
    out
}

/// Average log loss of predicting the scored answers with weights `w`.
fn loss(w: &[f64; 19], data: &[Vec<Answer>]) -> (f64, u32) {
    let mut total = 0.0;
    let mut n = 0u32;
    for seq in data {
        let mut state: Option<(f64, f64)> = None;
        for a in seq {
            if let (Some((s, _)), true) = (state, a.scored) {
                let r = fsrs::forgetting_curve(a.elapsed, s).clamp(0.0001, 0.9999);
                total -= if a.ok { r.ln() } else { (1.0 - r).ln() };
                n += 1;
            }
            state = Some(fsrs::step(w, state, a.elapsed, a.rating));
        }
    }
    (if n > 0 { total / n as f64 } else { 0.0 }, n)
}

fn to_unit(w: &[f64; 19]) -> [f64; 19] {
    let mut u = [0.0; 19];
    for i in 0..19 {
        u[i] = if HI[i] > LO[i] { (w[i] - LO[i]) / (HI[i] - LO[i]) } else { 0.0 };
    }
    u
}

fn from_unit(u: &[f64; 19]) -> [f64; 19] {
    let mut w = W;
    for i in 0..FREE {
        w[i] = LO[i] + u[i].clamp(0.0, 1.0) * (HI[i] - LO[i]);
    }
    w
}

/// Fit the weights to a deck's progress. `day` is today's local day number.
pub fn fit(progress: &Progress, day: i64) -> FitResult {
    let data = histories(progress);
    let (before, reviews) = loss(&W, &data);
    if reviews < NEEDED {
        return FitResult { reviews, needed: NEEDED, enough: false, fit: None, improved: false };
    }
    // How hard the standard weights pull: weaker as the history grows.
    let pull = 2.0 / (reviews as f64).sqrt();
    let base = to_unit(&W);
    let objective = |u: &[f64; 19]| -> f64 {
        let w = from_unit(u);
        let reg: f64 = (0..FREE).map(|i| (u[i] - base[i]).powi(2)).sum::<f64>() * pull;
        loss(&w, &data).0 + reg
    };
    // Adam over the unit-scaled weights.
    let mut u = base;
    let (mut m, mut v) = ([0.0f64; 19], [0.0f64; 19]);
    let (lr, b1, b2, eps, h) = (0.02, 0.9, 0.999, 1e-8, 1e-4);
    let mut best = (objective(&u), u);
    for t in 1..=120 {
        let mut g = [0.0f64; 19];
        for i in 0..FREE {
            let mut up = u;
            let mut dn = u;
            up[i] = (u[i] + h).min(1.0);
            dn[i] = (u[i] - h).max(0.0);
            let span = up[i] - dn[i];
            if span > 0.0 {
                g[i] = (objective(&up) - objective(&dn)) / span;
            }
        }
        for i in 0..FREE {
            m[i] = b1 * m[i] + (1.0 - b1) * g[i];
            v[i] = b2 * v[i] + (1.0 - b2) * g[i] * g[i];
            let mh = m[i] / (1.0 - b1.powi(t));
            let vh = v[i] / (1.0 - b2.powi(t));
            u[i] = (u[i] - lr * mh / (vh.sqrt() + eps)).clamp(0.0, 1.0);
        }
        let o = objective(&u);
        if o < best.0 {
            best = (o, u);
        }
    }
    let w = from_unit(&best.1);
    let (after, _) = loss(&w, &data);
    let improved = after < before - 1e-4;
    let chosen = if improved { w } else { W };
    FitResult {
        reviews,
        needed: NEEDED,
        enough: true,
        improved,
        fit: Some(FsrsFit {
            w: chosen.iter().map(|x| (x * 10000.0).round() / 10000.0).collect(),
            reviews,
            day,
            loss_before: (before * 10000.0).round() / 10000.0,
            loss_after: ((if improved { after } else { before }) * 10000.0).round() / 10000.0,
        }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{CardState, Seen};

    fn card(hist: Vec<Seen>) -> CardState {
        CardState { stage: 4, ok_days: vec![], demoted: false, lapses: 0, reps: 0, due: 0.0, mem: None, suspended: false, buried: None, added: None, hist }
    }

    /// A learner who forgets faster than the standard weights expect.
    fn forgetful(cards: usize) -> Progress {
        let mut p = Progress::new();
        for c in 0..cards {
            let mut hist = vec![Seen { day: 0, ok: true, stage: 3, g: Some(3), s: None }];
            let mut day = 0;
            for (k, gap) in [1, 3, 7, 15].iter().enumerate() {
                day += gap;
                // Long gaps fail most of the time.
                let ok = (c + k) % 4 != 0 && !(*gap >= 7 && c % 3 != 0);
                hist.push(Seen { day, ok, stage: 4, g: Some(if ok { 3 } else { 1 }), s: None });
            }
            p.insert(format!("n{c}"), card(hist));
        }
        p
    }

    #[test]
    fn too_little_history_asks_for_more() {
        let r = fit(&forgetful(10), 100);
        assert!(!r.enough);
        assert_eq!(r.needed, NEEDED);
        assert!(r.fit.is_none());
    }

    #[test]
    fn a_fit_predicts_the_history_better() {
        let r = fit(&forgetful(120), 100);
        assert!(r.enough, "{} reviews", r.reviews);
        let f = r.fit.unwrap();
        assert_eq!(f.w.len(), 19);
        assert!(r.improved);
        assert!(f.loss_after < f.loss_before, "{} vs {}", f.loss_after, f.loss_before);
    }

    #[test]
    fn choice_answers_are_not_scored() {
        let mut p = Progress::new();
        for c in 0..400 {
            p.insert(format!("n{c}"), card(vec![Seen { day: 0, ok: true, stage: 1, g: None, s: None }, Seen { day: 3, ok: true, stage: 2, g: None, s: None }]));
        }
        assert_eq!(fit(&p, 10).reviews, 0);
    }
}
