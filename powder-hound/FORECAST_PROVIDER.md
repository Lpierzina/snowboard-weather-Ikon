# Optional forecast-provider adapter (disabled)

Powder Hound v1 links to official bulletins and does not fetch, scrape, transform, cache, or rehost avalanche forecast data. `content.js` is a directory of outbound official-center links only.

Do not enable a data adapter until the provider has granted API access and its attribution, caching, update, archive, and display terms have been confirmed in writing. The adapter must remain independent from Powder Chase weather forecasts and Powder Chase scores.

If a provider is approved later, normalize only explicit provider values:

```js
{
  status: 'current' | 'expired' | 'not-issued' | 'unavailable',
  centerName: '',
  zoneId: '',
  zoneName: '',
  issuedAt: '',       // provider timestamp with timezone
  validUntil: '',     // provider timestamp with timezone
  dangerRatings: [], // provider values by explicit elevation band
  bulletinUrl: ''
}
```

Required safeguards:

- Show the issuing center, exact zone, issue time, validity time, and official bulletin link together.
- Treat `expired`, `not-issued`, and `unavailable` as distinct states. None may render as `Low`.
- Never carry an expired rating forward, derive danger from Powder Chase weather, interpolate a resort-level rating, or return a slope-level safe/unsafe verdict.
- Keep public observations in a separately labeled collection and never style them as professional forecasts.
- Fail closed: malformed, partial, stale, or unrecognized responses become `unavailable`.
- Preserve provider attribution and provide a direct path to the complete official bulletin.

