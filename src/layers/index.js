// The list of layers, in the order the panel shows them.
import {quakes} from './quakes.js?v=84';
import {alerts} from './alerts.js?v=84';
import {iss} from './iss.js?v=84';
import {outages} from './outages.js?v=84';

export const layers = [quakes, alerts, iss, outages];
