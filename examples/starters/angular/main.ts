import {
  afterNextRender,
  Component,
  DestroyRef,
  type ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core'
import { bootstrapApplication } from '@angular/platform-browser'
import { drag } from 'better-drag'

@Component({
  selector: 'drag-card',
  template: `
    <div class="grid">
      <section #card aria-label="Draggable card" aria-describedby="hint">Drag me</section>
    </div>
    <output>{{ position() }}</output>
  `,
})
class DragCard {
  readonly card = viewChild.required<ElementRef<HTMLElement>>('card')
  readonly position = signal('X 0 · Y 0')

  constructor() {
    const lifetime = inject(DestroyRef)
    afterNextRender(() => {
      const controller = drag(this.card().nativeElement, {
        bounds: 'parent',
        onChange: ({ x, y }) => this.position.set(`X ${Math.round(x)} · Y ${Math.round(y)}`),
      })
      lifetime.onDestroy(() => controller.destroy())
    })
  }
}

@Component({
  selector: 'drag-demo',
  imports: [DragCard],
  template: `
    @if (mounted()) { <drag-card /> }
    <button type="button" (click)="mounted.set(!mounted())">
      {{ mounted() ? 'Unmount' : 'Mount' }}
    </button>
  `,
})
class App {
  readonly mounted = signal(true)
}

bootstrapApplication(App).catch(console.error)
