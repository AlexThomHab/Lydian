import { Routes } from '@angular/router';

/** The pages, each loaded when first opened. */
export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'stretto' },
  {
    path: 'stretto',
    title: 'Lydian: Stretto',
    loadComponent: () => import('./stretto/stretto.component').then((m) => m.StrettoComponent),
  },
  {
    path: 'sequences',
    title: 'Lydian: Sequences',
    loadComponent: () =>
      import('./sequences/sequences.component').then((m) => m.SequencesComponent),
  },
  {
    path: 'invertible',
    title: 'Lydian: Invertible counterpoint',
    loadComponent: () =>
      import('./invertible/invertible.component').then((m) => m.InvertibleComponent),
  },
  { path: '**', redirectTo: 'stretto' },
];
