// What the subjects and exercises are called, in the app's language.
import { t } from '../i18n';
import type { SubjectId, TaskKind } from './types';

export const subjectName = (s: SubjectId): string =>
  ({ languages: t('Languages'), maths: t('Maths and physics'), sciences: t('Sciences'), history: t('History and geography'), programming: t('Programming'), music: t('Music'), humanities: t('Law and humanities'), general: t('General') })[s];

export const subjectLine = (s: SubjectId): string =>
  ({
    languages: t('Conjugation tables, genders, sounds that are easily confused, stroke order, listening, reading and speaking'),
    maths: t('Answers by value with units, numbers that change, worked solutions step by step'),
    sciences: t('Tap the diagram, balance equations, steps in order, sort into groups'),
    history: t('Dates on a timeline, places on a map, causes matched with effects'),
    programming: t('What does it print, the missing line, write it and run it'),
    music: t('Name the note, name the interval, music drawn on a stave'),
    humanities: t('Key points marked by Thoth, quotes with growing blanks, two cases compared'),
    general: t('Questions and answers, with any exercise where you want one'),
  })[s];

export const kindName = (k: TaskKind): string =>
  ({
    value: t('Answer by value'), order: t('Put in order'), sort: t('Sort into groups'), match: t('Match pairs'), equation: t('Balance the equation'), spot: t('Tap the picture'), timeline: t('Place on a timeline'), map: t('Tap the map'),
    table: t('Fill in a table'), pair: t('Which word do you hear?'), strokes: t('Write it stroke by stroke'), code: t('Code'), notes: t('Read the music'), points: t('Make the key points'), quote: t('Learn the words by heart'), compare: t('Compare two'),
  })[k];

export const kindLine = (k: TaskKind): string =>
  ({
    value: t('Marked by its value: any fitting unit counts, within 1%'), order: t('Steps or events, first to last'), sort: t('Each thing goes to its group'), match: t('Causes and effects, terms and meanings'), equation: t('The numbers in front of each substance'), spot: t('The place on a diagram or photo'),
    timeline: t('Exact is right, a few years out is nearly right'), map: t('A country, or a point on the map'), table: t('Conjugations and declensions, marked cell by cell'), pair: t('Two words that sound alike'), strokes: t('Characters, with the order checked'),
    code: t('What it prints, a missing line, or your own code'), notes: t('A note or an interval, from ABC notation'), points: t('Your own words, against a list of points'), quote: t('More words are left out as you learn it'), compare: t('Two cases or ideas, side by side'),
  })[k];
