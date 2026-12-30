# Civic Ledger Tulsa

An independent, nonpartisan, source-linked record of what Tulsa-area elected officials promised, how they voted and where the money went.

The site is plain HTML, CSS and JavaScript with no build step. Its records live in the `data` folder:

- `officials.json`: council members and state legislators
- `promises.json`: campaign promises, with their verification status
- `actions.json`: bills, votes, funding and initiatives
- `meetings.json`: council and committee meetings
- `committees.json`: committee seats
- `oversight.json`: oversight projects with timelines

Disputed records are kept out of these public files. Only promises with a verified source count toward fulfillment rates.

Moved from Base44 in December 2026. `scripts/prepare_data.py` converted the Base44 export.
