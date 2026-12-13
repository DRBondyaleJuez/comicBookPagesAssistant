import { mount } from 'svelte';
import App from './App.svelte';
// Not from base.css: the build lists the licenses of what scripts import.
import '@fontsource-variable/inter/index.css';
import './ui/theme/base.css';
import './ui/theme/theme.svelte';
import { locale } from './ui/i18n';

const target = document.getElementById('app');
if (!target) throw new Error('Missing #app element');

// The language is ready before anything is drawn.
await locale.init();

export default mount(App, { target });
