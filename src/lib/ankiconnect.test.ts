import { describe, expect, it } from 'vitest';
import { answer } from './ankiconnect.svelte';
import { data } from './store.svelte';

const call = async (action: string, params: Record<string, unknown> = {}, origin = 'chrome-extension://abc') => JSON.parse(await answer(JSON.stringify({ action, version: 6, params }), origin));

describe('dictionary connection (AnkiConnect)', () => {
  it('answers the version check tools start with', async () => {
    expect(await call('version')).toEqual({ result: 6, error: null });
    // Version 4 and older get the bare result.
    expect(JSON.parse(await answer('{"action":"version"}', ''))).toBe(6);
  });

  it('lets extensions in without asking', async () => {
    const r = await call('requestPermission');
    expect(r.result.permission).toBe('granted');
  });

  it('lists decks and the card shapes it accepts', async () => {
    data.decks = { d1: { id: 'd1', name: 'Japanese words', notes: {} } } as unknown as typeof data.decks;
    expect((await call('deckNames')).result).toContain('Japanese words');
    const models = (await call('modelNames')).result as string[];
    expect(models).toEqual(expect.arrayContaining(['Ankhwiz', 'Basic']));
    expect((await call('modelFieldNames', { modelName: 'Basic' })).result).toEqual(['Front', 'Back']);
  });

  it('reports unknown actions as errors, and bad JSON', async () => {
    expect((await call('deleteDecks')).error).toBeTruthy();
    expect(JSON.parse(await answer('nope', '')).error).toBe('request is not JSON');
  });

  it('runs several actions in one multi call', async () => {
    const r = await call('multi', { actions: [{ action: 'version' }, { action: 'modelNames' }] });
    expect(r.result[0]).toEqual({ result: 6, error: null });
  });
});
