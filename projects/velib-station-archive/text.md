# Building an open archive of Vélib’ station availability

![A woman in a striped dress holds a bicycle overhead and reaches toward a butterfly in a vintage Paris bicycle ad.](./cover.webp)

*Cover detail from G. Berni’s Cycles A. Mercier poster, 1880–1900. CC0, Paris Musées / Musée Carnavalet – Histoire de Paris. [Collection record](https://www.parismuseescollections.paris.fr/fr/musee-carnavalet/oeuvres/cycles-a-mercier-14-rue-de-birague-paris-les-meilleurs-les-meilleur-marche)*

I started collecting Vélib’ data while building [roule](https://d1col8wtlzn2g.cloudfront.net/), a trip planner for Paris’s bike-share network. I wanted to answer two questions. If I leave now, will there still be a bike when I reach the pickup station? Will there be a free dock when I get to the other end?

The live feed gave me the latest counts. To train and evaluate forecasts, I needed to know what each station had reported in the past, when I’d collected it, and where the gaps were. [CityBikes](https://data.citybik.es/) records changes in bike and dock totals, so a stretch without rows could be a quiet station or a gap in collection. [Angelo Saadeh’s archive on Hugging Face](https://huggingface.co/datasets/angelosaadeh/velib) has minute-scale snapshots and a current station table. I also wanted to keep each day’s station metadata and a record of the polls themselves.

I’m publishing the archive so anyone can study station availability or test a forecast without collecting the data first. The Hugging Face mirror is published under the [Open Database License (ODbL 1.0)](https://opendatacommons.org/licenses/odbl/1-0/).

[![Explore Alexperiments/velib-station-archive on Hugging Face](./hugging-face-preview.png)](https://huggingface.co/datasets/Alexperiments/velib-station-archive)

## What’s in the archive

| Table | What one row represents |
| --- | --- |
| `station_status` | One station in a valid snapshot. It includes the number of free docks, counts of mechanical and electric bikes, operating flags, when I collected the snapshot, and when Vélib’ says the station last reported. The archive keeps observations even when the counts stay the same. |
| `station_information` | One station in a metadata snapshot, with its name, code, coordinates, and reported capacity at the time. |
| `collection_heartbeats` | One recorded attempt to fetch either feed. It includes the scheduled time when known, the actual start time, the outcome, the feed’s update time when available, and which stations appeared in a valid response. |

Suppose I’m evaluating a forecast for one station at 08:15. A reported count of zero tells me the station reported no bikes. If there’s no station row, I can check the heartbeat to see whether the poll failed or the station was absent from a valid response. A scheduled minute with no heartbeat has no recorded attempt. Those cases affect which observations I can use to score the forecast.

## Collecting and publishing the data

I use Amazon EventBridge Scheduler to invoke an AWS Lambda collector every minute for `station_status` and at midnight UTC for `station_information`. The collector records when the poll was supposed to run and when it actually began.

The source is [Vélib’ Métropole’s public General Bikeshare Feed Specification (GBFS) API](https://www.velib-metropole.fr/donnees-open-data-gbfs-du-service-velib-metropole). Vélib’ Métropole lists the feeds under its Licence Ouverte / Open License. The source data is credited to Smovengo / Syndicat Autolib’ Vélib’ Métropole.

The collector stores the original response bytes in Amazon S3, gzip-compressed, along with a SHA-256 checksum and HTTP status. It keeps HTTP error responses too. If the request fails before a response arrives, the attempt log records the failure. Rows from a valid response share a `snapshot_id` that links them to the heartbeat for the corresponding feed.

At 01:15 UTC, a second Lambda processes the previous UTC day. It checks the raw response checksums, validates and normalizes the records, and publishes one Zstandard-compressed Parquet file per table. Each file has a JSON manifest with a row count, schema version, checksum, and collection summary. The mirror job checks the Parquet checksums and commits all three tables and their daily manifests together on Hugging Face.

## Downloading the data

CloudFront coverage starts on 25 October 2026. The reliable coverage, after some testing, starts on 30 October 2026, together with the [Hugging Face mirror](https://huggingface.co/datasets/Alexperiments/velib-station-archive). 

Both hosts use `<table>/date=YYYY-MM-DD/data.parquet`, with `manifest.json` beside each daily file. CloudFront also has a catalog at `<table>/manifest.json` that lists the available dates.

Hugging Face is the preferred way to access the archive. To load one day of station status, use the `datasets` package.

```python
from datasets import load_dataset

status = load_dataset(
    "Alexperiments/velib-station-archive",
    "station_status",
    data_files="station_status/date=2026-11-15/data.parquet",
    split="train",
)
```

## Limitations

The poll can start a little after its scheduled time, and a successful fetch can still contain an old station report. I keep the poll time and the operator’s report time so you can check both. Older dates have less evidence about when collection attempts were scheduled. Treat null values as unknown. To study individual rentals, returns, or journeys between stations, you’ll need a separate trip dataset.
