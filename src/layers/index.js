// The list of layers, in the order the panel shows them.
import {quakes} from './quakes.js?v=16';
import {planes} from './planes.js?v=16';
import {alerts} from './alerts.js?v=16';
import {iss} from './iss.js?v=16';
import {outages} from './outages.js?v=16';

export const layers = [quakes, planes, alerts, iss, outages];
