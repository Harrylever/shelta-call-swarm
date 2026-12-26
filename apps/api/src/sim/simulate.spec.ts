import { personas } from '../personas/personas';
import { offlineCall } from './offline';

describe('offline simulation', () => {
  it.each(personas.map((p) => [p.key, p] as const))(
    'the recorded %s call ends and finds what it should',
    async (_key, persona) => {
      const result = await offlineCall(persona);
      expect(result.endedBy).toBe('caller');
      expect(result.extractionErrors).toEqual([]);
      expect(persona.check(result.offer)).toEqual([]);
    },
  );
});
