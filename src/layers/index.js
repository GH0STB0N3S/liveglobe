// The list of layers, in the order the panel shows them.
import {quakes} from './quakes.js?v=37';
import {planes} from './planes.js?v=37';
import {alerts} from './alerts.js?v=37';
import {iss} from './iss.js?v=37';
import {outages} from './outages.js?v=37';

export const layers = [quakes, planes, alerts, iss, outages];
