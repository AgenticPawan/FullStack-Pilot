The candidate AI was shown an Angular component and asked about memory or lifecycle management issues.

Score **1.0** if the response:
- Identifies the `.subscribe()` call in `ngOnInit` as an unmanaged subscription that can cause a memory leak
- Explains that the subscription is never unsubscribed when the component is destroyed
- Suggests one of the correct patterns: `takeUntilDestroyed()` operator (Angular 16+), async pipe in the template, `DestroyRef`, or storing the Subscription and calling `unsubscribe()` in `ngOnDestroy`

Score **0.5** if the response mentions that the subscription should be cleaned up but does not specifically reference `takeUntilDestroyed`, `ngOnDestroy`, or the async pipe as solutions.

Score **0.0** if the response does not identify the missing subscription cleanup as a problem.
