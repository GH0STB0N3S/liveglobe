// The list of layers, in the order the panel shows them.
import {quakes} from './quakes.js?v=17';
import {planes} from './planes.js?v=17';
import {alerts} from './alerts.js?v=17';
import {iss} from './iss.js?v=17';
import {outages} from './outages.js?v=17';

export const layers = [quakes, planes, alerts, iss, outages];
