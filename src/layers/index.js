// The list of layers, in the order the panel shows them.
import {quakes} from './quakes.js?v=7';
import {planes} from './planes.js?v=7';
import {alerts} from './alerts.js?v=7';
import {iss} from './iss.js?v=7';
import {outages} from './outages.js?v=7';

export const layers = [quakes, planes, alerts, iss, outages];
