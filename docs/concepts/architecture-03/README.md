# SynthCity · Architecture references III

GPT Image concepts from the owner for the next families, with the existing city as the style reference. Keep the game's darker night exposure; the plates are references for massing and construction, not for brightness.

## Building plates

![Six building types](buildings.png)

| Plate         | Where it went                                                                                                                                               |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| O01 office    | `office` family (`src/generation/families/office.ts`): a glass prism on a wider stone base, a lit executive top or a louver screen, notched corners on some |
| M01 mixed use | `midrise` family (`src/generation/families/midrise.ts`): a cluster of mid-rise buildings over a row of shops, with a solid sign tower on the tallest        |
| S01 corporate | the corporate tower's lantern crown: a lit glass top set back over a cornice, with masts                                                                    |
| S02 landmark  | the corporate tower's stepped crown (setback terraces, unlit edges); the braced exoskeleton and cantilevered sky deck are still open                        |
| R01, R02      | covered by the residential family; R02's planted sky bridge between two slabs is still open                                                                 |

## City view

![Dense city](city.png)

Most blocks in the concept are mid-rise clusters, with towers rising out of them in the downtown. The `midrise` family is that fabric: two to six buildings per block, different heights and facades, alleys between them, roofs crowded with AC units and water tanks.
