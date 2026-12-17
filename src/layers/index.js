// The list of layers, in the order the panel shows them.
import {quakes} from './quakes.js?v=47';
import {planes} from './planes.js?v=47';
import {alerts} from './alerts.js?v=47';
import {iss} from './iss.js?v=47';
import {outages} from './outages.js?v=47';

export const layers = [quakes, planes, alerts, iss, outages];
