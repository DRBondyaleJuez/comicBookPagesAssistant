import { mount } from 'svelte';
import App from './App.svelte';
import './ui/theme/base.css';
import './ui/theme/theme.svelte';

const target = document.getElementById('app');
if (!target) throw new Error('Missing #app element');

export default mount(App, { target });
