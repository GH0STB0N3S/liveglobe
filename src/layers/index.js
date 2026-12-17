// The list of layers, in the order the panel shows them.
import {quakes} from './quakes.js?v=40';
import {planes} from './planes.js?v=40';
import {alerts} from './alerts.js?v=40';
import {iss} from './iss.js?v=40';
import {outages} from './outages.js?v=40';

export const layers = [quakes, planes, alerts, iss, outages];
