<script lang="ts">
  import type { Plate } from '../plate/types';
  import PlateImage from './PlateImage.svelte';

  let { plates, labelFor, onDone }: {
    plates: Plate[]; labelFor: (p: Plate) => string; onDone: (picks: (number | undefined)[]) => void;
  } = $props();
  let picks = $state<(number | undefined)[]>([]);
  const toggle = (j: number, i: number) => (picks[j] = picks[j] === i ? undefined : i);
</script>

<section class="landed">
  <h2 class="serif">Which one landed most?</h2>
  <p class="hint">
    One tap{plates.length > 1 ? ' for each Plate' : ''}. Leave it blank if nothing stood out.
  </p>
  {#each plates as plate, j (plate.id)}
    <div class="plate">
      <div class="head">
        <div class="thumb"><PlateImage spec={plate.image} uid={`landed-${j}`} /></div>
        <div class="label">{labelFor(plate)}</div>
      </div>
      {#each plate.prompts as p, i}
        <button class="row" class:on={picks[j] === i} aria-pressed={picks[j] === i} onclick={() => toggle(j, i)}>
          <span class="dot"></span>
          <span class="serif">{p.text}</span>
        </button>
      {/each}
    </div>
  {/each}
  <div class="actions">
    <button class="pill" onclick={() => onDone(plates.map(() => undefined))}>Skip</button>
    <button class="pill solid" onclick={() => onDone(plates.map((_, j) => picks[j]))}>Done</button>
  </div>
</section>

<style>
  .landed { margin-top: 18px; }
  h2 { font-weight: 400; font-size: 24px; }
  .hint { font-size: 13px; color: var(--dim); margin-top: 2px; }
  .plate { margin-top: 18px; }
  .head { display: flex; gap: 14px; align-items: center; margin-bottom: 4px; }
  .thumb { width: 56px; flex: none; }
  .row { display: flex; gap: 12px; width: 100%; text-align: left; padding: 14px 0; border-bottom: 1px solid var(--rule); font-size: 17px; line-height: 1.35; align-items: flex-start; }
  .dot { flex: none; width: 20px; height: 20px; border: 1.5px solid var(--dim); border-radius: 50%; margin-top: 2px; }
  .row.on .dot { background: var(--fg); border-color: var(--fg); box-shadow: inset 0 0 0 3px var(--bg); }
  .row:not(.on) .serif { color: var(--dim); }
  .actions { display: flex; justify-content: flex-end; gap: 10px; margin-top: 18px; }
</style>
