# Teaching and testing the bar and phrase finders

These scripts use the app's own code in `src/analysis/`. The results are in
[docs/jump-points.md](../../docs/jump-points.md).

You need the [Harmonix Set](https://github.com/urinieto/harmonixset): its `dataset` folder, and the
`melspecs` folder from its mel-spectrogram download (1.3 GB). Read the licence that comes with it.
Put both in one folder outside this project, then:

```sh
node tools/jump-points/run.mjs train <that folder>
node tools/jump-points/run.mjs score <that folder>
```

- `train` learns from 563 songs and writes `src/analysis/weights.json`. It prints how well each part
  does on songs it wasn't taught with. About half a minute.
- `score` runs the app's choices on the other 349 songs. **Don't tune anything to its result**, or it stops
  being a fair test.
