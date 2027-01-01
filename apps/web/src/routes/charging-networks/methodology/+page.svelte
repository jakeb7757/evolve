<svelte:head><title>Methodology · Evolve</title></svelte:head>
<article class="max-w-2xl space-y-4 leading-relaxed">
  <h1 class="text-3xl font-black">Methodology</h1>
  <h2 class="text-xl font-bold">Community reports</h2>
  <p>
    We divide successful attempts by all successful and failed attempts posted
    in the past 30 days. Busy, queued and untried reports appear in the total
    only. With zero attempts we leave the percentage blank.
  </p>
  <p>
    We count each public record once. Edits keep its original post age. Records
    with unknown post times, hidden or deleted posts and inactive accounts are
    excluded. The post date can differ from the visit date.
  </p>
  <p>
    Drivers decide whether to post and can report more than once. Small samples
    can swing sharply. We show counts for every sample and do not rank stations
    by these reports. Any future ranking would require at least 20 attempts from
    five distinct accounts in the window. Even then, self-selection prevents
    measuring uptime.
  </p>
  <h2 class="text-xl font-bold">Infrastructure Score · v1.0</h2>
  <p>
    We compare selected US public DC fast charging networks with at least 10
    accepted sites in the current import. Smaller networks retain their counts.
    Scores use advertised equipment only. Private observations, measured speeds
    and prices stay out of this comparison.
  </p>
  <ul class="list-disc space-y-2 pl-5">
    <li><b>25% coverage</b> — share of the 50 states and DC with a site.</li>
    <li>
      <b>20% port count</b> — log(1 + ports) divided by the largest eligible network’s
      log(1 + ports).
    </li>
    <li>
      <b>20% site size</b> — average ports per site divided by 12, capped at 100%.
    </li>
    <li><b>15% large sites</b> — share of sites with at least eight ports.</li>
    <li>
      <b>15% power</b> — share of sites with known power rated at least 150 kW, multiplied
      by the fraction with known power divided by 0.8, with the multiplier capped
      at one. No known power earns zero points.
    </li>
    <li>
      <b>5% connector support</b> — both CCS and J3400 earn full credit, either earns
      70%, and CHAdeMO alone earns 20%. Each needs 5% of port count rounded up, with
      a minimum of one and a maximum of 25 connectors required.
    </li>
  </ul>
  <p>
    We round to one decimal before grading. S starts at 90, A at 80, B at 70, C
    at 60 and D at 50. Lower scores receive F. Equal scores appear
    alphabetically.
  </p>
  <a class="inline-block font-bold underline" href="/charging-networks">
    View networks →
  </a>
</article>
