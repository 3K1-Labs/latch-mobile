import { isSessionFor } from '../session-owner';

const token = (claims: object) =>
  `h.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.s`;

it('accepts only a sign-in made by that address', () => {
  expect(isSessionFor(token({ sub: 'CONE' }), 'CONE')).toBe(true);
  expect(isSessionFor(token({ sub: 'CTWO' }), 'CONE')).toBe(false);
});

it('says no when the owner or the token is unknown', () => {
  expect(isSessionFor(token({}), undefined)).toBe(false);
  expect(isSessionFor(token({}), 'CONE')).toBe(false);
  expect(isSessionFor('garbage', 'CONE')).toBe(false);
  expect(isSessionFor('a.b.c', 'CONE')).toBe(false);
});
