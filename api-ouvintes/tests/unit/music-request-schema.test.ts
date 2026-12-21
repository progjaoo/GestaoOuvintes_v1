import { describe, expect, it } from 'vitest';
import { musicRequestInput, musicRequestStatusInput } from '../../src/modules/music-requests/schema.js';

describe('music request input', () => {
  it('trims bounded plain text and permits an omitted message', () => {
    expect(musicRequestInput.parse({ songTitle: '  Lugar Secreto  ', artist: '  Gabriela Rocha ' }))
      .toEqual({ songTitle: 'Lugar Secreto', artist: 'Gabriela Rocha' });
  });

  it.each([
    { songTitle: '', artist: 'Artista' },
    { songTitle: 'Música', artist: ' ' },
    { songTitle: 'x'.repeat(121), artist: 'Artista' },
    { songTitle: 'Música', artist: 'Artista', message: '<script>alert(1)</script>' },
    { songTitle: 'Música', artist: 'Artista', profileId: 'another-listener' },
  ])('rejects invalid or client-controlled fields: %j', (value) => {
    expect(musicRequestInput.safeParse(value).success).toBe(false);
  });

  it('rejects a status that is not part of the operational workflow', () => {
    expect(musicRequestStatusInput.safeParse({ status: 'played' }).success).toBe(false);
  });
});
