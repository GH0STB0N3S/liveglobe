// The list of layers, in the order the panel shows them.
import {quakes} from './quakes.js?v=53';
import {alerts} from './alerts.js?v=53';
import {iss} from './iss.js?v=53';
import {outages} from './outages.js?v=53';

export const layers = [quakes, alerts, iss, outages];
