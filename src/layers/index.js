// The list of layers, in the order the panel shows them.
import {quakes} from './quakes.js?v=46';
import {planes} from './planes.js?v=46';
import {alerts} from './alerts.js?v=46';
import {iss} from './iss.js?v=46';
import {outages} from './outages.js?v=46';

export const layers = [quakes, planes, alerts, iss, outages];
