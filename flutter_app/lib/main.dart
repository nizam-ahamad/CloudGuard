import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data' show BytesBuilder;

import 'package:flutter/services.dart';
import 'package:flutter_displaymode/flutter_displaymode.dart';
import 'package:material_ui/material_ui.dart';
import 'package:path_provider/path_provider.dart';
import 'package:share_plus/share_plus.dart';
import 'package:webview_flutter/webview_flutter.dart';
import 'package:webview_flutter_android/webview_flutter_android.dart';

import 'services/background_transfer_service.dart';
import 'services/google_auth_service.dart';
import 'services/share_upload_service.dart';
import 'widgets/native_video_overlay.dart';
import 'widgets/share_upload_sheet.dart';

/// Fallback circular CloudGuard Shark logo matching the native Android launcher badge.
final Uint8List _cloudGuardSplashLogoBytes = base64Decode(
  'iVBORw0KGgoAAAANSUhEUgAAAJAAAACQCAYAAADnRuK4AAABCGlDQ1BJQ0MgUHJvZmlsZQAAeJxjYGA8wQAELAYMDLl5JUVB7k4KEZFRCuwPGBiBEAwSk4sLGHADoKpv1yBqL+viUYcLcKakFicD6Q9ArFIEtBxopAiQLZIOYWuA2EkQtg2IXV5SUAJkB4DYRSFBzkB2CpCtkY7ETkJiJxcUgdT3ANk2uTmlyQh3M/Ck5oUGA2kOIJZhKGYIYnBncAL5H6IkfxEDg8VXBgbmCQixpJkMDNtbGRgkbiHEVBYwMPC3MDBsO48QQ4RJQWJRIliIBYiZ0tIYGD4tZ2DgjWRgEL7AwMAVDQsIHG5TALvNnSEfCNMZchhSgSKeDHkMyQx6QJYRgwGDIYMZAKbWPz9HbOBQAAAyaElEQVR42u19d3hVRf7+OzPn3hQSCKEEQlNAhEhvS5cuq4BItzwWUEBdiuAqq7voF1EXpYhlEfAH6FIUsACKIIJUKYIgqIRIkSZgaKEkufeemc/vD86cPffmJrkhhRBynuc8EnOTnDPzzvtp73yGoQhdRMQAMAAcADHGZJDPRACIN02zmmEY1aSUVRljlQCUBxALoCQRRTLG3ERkAABjzCQiL2MsFcBFAOcA/ElEJ4QQR03TPGIYxhEAfzDG0oL8TWE9l7Kei4rKmLMiAhp+dZ6ZGfC9SAC1pJQNhRANlVJ1iag6gDghRGRePoeUMhXAacbYIc75z1LK3UKI3QCSLOA5n8sAQADUjQ4mdgMDhwPgTtBYK70+gDuVUu0BNOGcV85kwsmaRAoyHpmNCwX8V3+WCSGC/oxS6jiAnZzzdQDWA9jjZEYLTIoxpooBVHBsY69cIgo3TbM157wHgC6MsQTGmHMCQUSmc7IttmJ5/GxOQJJl+gzOufMzIKJfAaxWSi03DGMzYyw9s3crBlA+so3X623ucrn6K6Xu5ZzXDAIYDRR+nZ9daVAFAkopdYBzvtTn8y1yu93bb0RWYjcAcJimfCKKAdBXKfUo57y1wxwpy0Hl1xswIQJKAeBCCO4A02bO+VwASxhjFxwmmQozkFhhNlUO4NwC4Aml1COc80oBTFPoQZMdmJzMpJQ6wTn/EMAsxtjvDiAVStPGCiFwhDZVRHQbgJFKqYc559EW20giYtxpC4rApZRSjDESQgjr60uc848ATGOM/eYwbbIwAYkVIvAIzTipqalVwsLCngUwmHNewgKOaYGLoQhfljMuhRCGBaQrAP6fx+OZFBkZeSxwrG56ADnNFRFFSilHMcbGcM5jbybghACkc0Q0WQjxFmMstbCYNXadB8lwmKteSqnXOOd1bmbghACkfZzzFxhjXwSO4U0DoADWqQLgDQADi4ETOpAAfAzgOcbYsevJRux6+jpE9LBSahLnvJyUUhaGvM0NErmREEIopZI5588yxj66Xr4Rux4mi4hiAbwN4EEAME1Tcs5FMTxyFLVJwzD0mM0HMIIxdq6gTRoraJPl9XrbCiFmc85rWqzDi81VrsyastjogJRykNvt3liQJo0XUDYZjDFpmuZwIcRaCzwmY6zY18nN6r96CSmlyTmvKYRYa5rmcIeLwG9oBtI2mYgMpdR7nPMhugpe7Ovki2/EhBBMKTWTc/605S7kq1/E8xs8KSkpZZRSKy3wmNbKKQZP3rMR11Es53yIUmplSkpKGWsBixuKgbQjl5aWVt3tdi/jnN9hmSyjeKoLhI1MIYShlPrF6/X2jIiIOJRfzjXLx0irnlJqBee8cjF4riuIjnPO72aM7c0PEPF8Ak8TpdRaznll0zRlMXiui0kzrPRIZaXUWiJqYs2NUSgZSIPH6/U2EUKs5pyXllJKxlhxfuf6MpG0wvzzUsoubrd7Z14yEc9Dh9n0eDz1hBAri8FToACBUiorJhJSSsk5Ly2EWOnxeOrp6KxQMBARccaYIqJblFKbOOeVisFTsBfnPEsQBTDRCc55G8bY73rurhsDWYkqIqLSlsNcyfJ5isGT78xji/SxZs2aUHwiYflElZRSK4iotDV3/LoASG/iW7dunVBKfco5r2PlIIrBUwCXlCaEEHj++efw3/9+BM45TNPMjql01rqOUurTdevWCQDMmssCZyDBGJNt2rSZzjnvUByqF9xlmibcbjeWL1+GyZOnoH79+jmKziwQdWjTps10K0t9zYveyE3EZZrm34QQjyulfIwxV/HU5np3q57kDI4yEdn/3+12Y8+ePXjggQfAGEOtWrcH/bmsQKSU8hmG8bhpmj8xxt691siMXWuJwuv1thRCbLxaEC6uqOdB3iYkAChFOHfuDJo1awbGgMuXL2PVqm/QqFFjmKaJUPca6Eo+YwxSyrZut3vLtdTNjGvwe4iIYpRSCyybqorBk3vweDwerFy5EtHR0YiPr4jIyEgoRbh8+RLOnDmLpKQkcM4waNBg9O3bB0ePHkX79u2xd+8eVK5c2Y+hQq3kO3a3LCCiRgAuEhHLiQyEXYvpklIu5JwPLPZ78sZsuVwubNq0EW3btvufgymYleP532eXLFmMNWvWYPr099GkSSP8+eefCA8PR1LSAds3yuluJ0fJ42MhxP05NWVGTpOFRPQggGLw5GEiEAA2bNgAzjluu60GYmJKw+fzgTEgPDwckZFRGDZsGI4fP4bp099HVFQJlClTFjt37kK/fn3x3XffIS4uDgkJCfB6vTAMAzl1qoUQA4noS8bY/JyYMiOH+Z6KSqm39dbc4unPG/MFAD/+uAtKKbz88ngMHDgQSilwzm3TtGLFVxg5chQ4Z7jllmo4c+YsAOCOO+7AJ598gq+++grffPMN6tSpA6/XCyFETkwaV1czkW8T0VoAp0NNMvIcmEyllHqbcx6rlCoWhOUR+xiGASklkpISAQB16tSxyxNXWYhh27at6NOnD1wuAcMw0KRJUxw8+BsAoFq1aihXrjyOHz+ODh06YNGiRXC73RBCZJuddmqJlFJkze3bFnBYnuSBNJ35fL7unPO+Vl2lOFmYhwyUkpKCU6dOoXTpUoiPjwdjDEopGIaBU6dOon///vD5fDBNhXbt2iEyMhIpKZcAAOXLl8ezz45Bv379cPr0aQwYMACDBw/GyZMnYRiGbSJDKIfomllfn8/XPVQhGg8x6opgjL2Fq21KiiOuPPZ/UlNTcenSJZQpUwYlS5a0mcnn82HAgAE4evQYwsPDwBhwzz33YM2ab8EYg8tloHLlKihVqhQWLVqESZMmISYmBrNnz0bjxo2xefPmkOpkAUEVMcbesloBUnZZ6iwBtG7dOsEYU1LKUUKIGlaRtNh0Ic+36EBKibCwcBiGAaUUvF4vHn30EWzYsBFRUZG4ciUNjRs3woULF5CUdABCMJQpUwZVqlQBEcHj8WDMmDGYN28e3G63HaHlMLTnUkppzfUoxpiyyh05d6Itx1kSUQWl1POWk1VsuvLUfFmTYAjLFzIhpYTb7cahQ4fw8ccfw+122RnqgQPvx8KFC8A5g2kqVK1aBTExMX45oE2bNsHr9eLee+9FkyZNriW0F1ankOeJaE52DjXPLteklHqBc16KiIoThvkkSY+KikZ0dEmcP38e6elXm7zWrFkTbdu2gdfrQ3q6F40aNUBERCR27tyFiIhwAMDtt9cGYwxerxculwtJSUn4z3/+A845nnnmGT8zmcMEo+Kcl1JKvWAlFVmOTJjFPspq7PR4MfvknwOtlEJ0dDRuvfUWJCefwalTp+3vde16lw2Ce+7pjkWLPrYYy4BhGKhevbr9fcYYxowZg4sXL6J///648847YZpXK/bXcAlrzh+3MKAyk33wbNjnOc55RDH7IF8r64wxNG3aDEoBP/2022aN9u07AACqVKkEw3Bhy5atCA93IyXlEkzTRPny5aGUQkREBKZMmYIvv/wSFSpUwJtvvpkTxzkrFopQSj2XFQvxLNinMoCHlVJUVNiHiGCaJkzzqq9htckrFInETp06ASAsXboUjDGLVa5+pmXL1li1aiW8Xh+8Xh/atm2LN954A7179wHnHMuWLcPYsWPhdrsxZ84cVK5cGVJK5LKJm7Dm/mELCyok8ZlW7ft8vteIiEzT9EkpqSjcmV1er5c8Hg/5fL4CfybTNImI6Ny5cxQXV56io6Pot99+IyKiwYMHUXh4GPUf0J84Z3TPPffQunXr/J59xYoVFB0dTQDogw8+sN8nj57NR0Tk8/lec2Ij02KqI+aPVkolcc7LWyjkN3qYLITAzp07sWzZMsTHxyMuLg41atRA9erVERUVZX/W5/NZxUxR4AXVMWOewZQpb2HcuH/hmWdGo2LFOERFRUEpoEKF8ti79xc/Vpk+fTpGjhwJn8+HqVOnYtSoUTmuhWU3dJxzppT6k3NeC8AlizUpS/YxTXOQxT5mUWAe0zTJNE06ffo01atXjxx9m6lq1arUu3dvmjlzJh05csRe2aZp5tlKzu72+XyklKKDBw8SAHr11Qk0efIkAkBRUREEgGbNmmk/286dO6lPnz6Eq32C6P33389T5gkYO9Maj0GZsVCGThqmaW4lIlVUAKQniYjowoULlJCQQEIIMgzDr7t8qVKlaMCAAbR69Wo/IBWEadPP9+KLL9DSpV9QjRq3UliYmwxDUN26CXT+/HmaM2cO3XvvvfZz169fnzZs2JBv4HEASJmmuTXLjh+67uHxeBpLKZVpmso0TSoqAJJSktfrJSKi3bt3U2RkJBmGQS6Xy76dYGrXrh0tXbrUz0/K7/HweDxERLRp00Y/cM+b91+bcQBQ+fLl6ZVXXqFLly7lK3gcIFJSSuXxeBo7seLnAznEYpM556MBmAAM0zRtaUFRaM2sBelTp07F6NGj4XK5/LTIWkKhdzh06tQJ48ePR6tWrWwfKT/8I/1c06ZNw/r163Hffb3wzTerQaRw77290L9/f7Rp0wa9e/fGwIEDUbFixXx9nkxEZ1OEEGOcojOmnWcrdHRLKROFELdcuHBBSSl5mTJl/JxRnZy6UdNCWqAOAE2bNsWePXtsSYVfDCuEDSTOOf72t7/hlVdeQcmSJfPaUbXHVimFDz/8EJMmTcLJkyfRo0cP/Otf42AYAl6vFwkJCX7OPue8QOaBiJQQgkspfxdC1GaMea3kpW3POAAyTbOVEOIWpZS6ePEi79atGzp37owJEyZg27ZtYIzZWhPTNK97DiU32V/DMPCvf/0r03fQeSKXywXGGN5++220aNECmzZtgtvthpQyz97fNE0YhoGlS5di7NixuPfeXpg6dSr27t2LH3/ciZo1ayIhIQFSSni9XkgpC3QRW0VWJYS4xTTNVpYp5cFyP9OISHk8Hh8R0fr16/38gqZNm9I777xDZ8+eJSIipVSBRSr55XPUqlWLAJBhGMQ5z/R2u93256ZNm5anDrZpmqSUopUrV9ILL7xAtWrVokqVKtGcOXPs57weOaogOSHl8/mmOTGjUSQtu3aX1SaNe71etGvXDv/9738BXN2LtGPHDgwfPhwNGzbEpEmTkJaWZvsQNxobaZ+jT58+9v7yUFiCiDBy5EgMGzbMrkvlpmygc1RJSUkYMGAADh8+jHfeeQe9e/dGqVKlbDNVCPxPfXLSXfrMjsDoq4GUUlm3X1QwfPhwAkDh4eF+0codd9xBX375pV+kcqNFZGvWrAmJgfQthLDZqEuXLvTnn3/m6t31GI8ePdqP7T/77DMiIvJ4PIVp3HQ01sDGjiN5OCqwdKEp2uPxUKNGjQgAuVwuv0EEQEOHDqWLFy8WxhfOtoRw7NgxKlGihJ2UCwVEnHMKCwuzF9GxY8euCUTadJ0/f57i4uJsU1mxYkU6fvy4nQAtRGPmszAySpsx7jj/s0NgaK+Lem63G7Nnz4bb7bZNlaZ0wzAwY8YMtGrVCjt27IDb7b6hHOzY2FjExsbmaGuwjoLcbjd++eUXdOjQAYmJiXC5XNk2OAh01Blj+PTTT3H69GmEhYXB6/Xi5ZdfRqVKlezvF8LjwTRWSJ9XEQGgabD6mBBXQ8iGDRti7Nixfgo3HXq63W78/PPPaNeuHebMmWMDrbCDSGuPw8PDc+VHHThwAB07dsT+/fvhdrvtelq25W5r58SMGTPAGEN6ejrq16+Pxx57zI60Cun5ck0tnbztBzVQSpHT/wmkWp/PR2lpaXT77bcTYyyDz+ByuYhzTgDo+eefL9AyQG5MWEpKClWsWDHHJixYhFa9enU6cOAAEZHt3wTeXq+XvF4vpaenk5SSNm7caLsGAGjlypWF3Z9USikiogZ2FCalbGSZK5lZ7oSIEB4ejjfffDMos2i6dblcmDhxIh566CEQUU53BRT4jog///wTZ8+ezZWpME0TLpcLhw4dQtu2bbFgwQJ4vV643e4Mt8vlgsvlQlhYGDjneP/9922T2K1bN3Tp0gVpaWnOA4QLXc9FqyFDI5uSpJTTOOcjstuurBNwXbt2xerVq/3KAM7L5XLB4/GgR48eWLJkiR3qFqZSiJ70Tz75BPfff3+m7+LsnJHdQnA2eapVqxbatGmD2rVro1SpUggPv7rjIioqCiVKlEB0dDQYY+jWrRvOnz8PzjkSExNRs2bNoItTP5sO66+Xb+Qoa7wthBjJrMFcI4TomF1vQ61b2b59O1q2bGkzU7BLg6hnz5747LPPbN1uYXEK9bv07NkTy5cvD1oT00BzvmN2i0C/Y3bOdGRkpA0M0zQxYsQIdO3aFStWrEDNmjVRt25dVK1aFRUqVECpUqWCOvGa4QtyYepei1LKtYZhdAIRhUspD1k+iww1f9K7d28CQG63O9tQ95FHHimwinZOckDbt28nwzBsaUewqrzhclG1W6pR/fr1KSoqKmS/yDAMcrvdQW/GGH3++efUokUL4pxTzZo1ae7cuX5jlx/74i2sRPg12TRNc2lu9ocFk2k6lW6DBg2yBzcbva094LkZgGAp/y1bttDjjz+eoYnBrFmz6Mcff8yR0EuXOgDQE088QRaD22G3Zsm8ukzTpD/++IO+++47Gj9+PLVq1co2q+3bt6dPP/0038/3cDjQS+0j4XXbetM0RwkhpmbXIyiYJINzjhYtWuCHH36w26Q426MMGzYM06dPt0/nK+gWL7r5ldaynDhxAkuWLMEnn3yCLVu2ICIiAgcPHsR9992Hbdu2ZdkrKLM2No8++ijmzJmToQ9SSkoKzp8/j/Pnz+PixYu4dOkSLl++jIsXLyI1NdVu76Jvr9eL9PR0eL1epKSk4OzZszh58iSOHz+O5ORkW9bRsmVL9OnTBz169EDVqlX9Tn/Or9Z4ujeQlPIZwzDeIiKDEZFgjEmPx9PAMIxdwfokZtcjcPny5ejZs6fdSEp35ACACRMm4MUXX7xu4AkEOxHB5XLZ/2/Xrl1YvHgx2rdvj1tvvRUNGjRAenp6huMPnH0hMwPRF198gc6dO+ODDz7A7t27sW/fPpw4cQLnzp1DWlraNSkFIiMjccstt6Bu3bpo1qwZWrRogQYNGiA6OtpvHoioIHoqkvX3GoWFhf1kH7pCRIyIDNM0E0P1g5wtgOvVq0eMMb98TXx8PC1fvrxQ9QXKyrzpfy9fvtyvHBAYgQXbwGcYBjHGqH79+nT06NEMEZ/L5aKwsDA/+Wl4eHiGOyIigtxuN5UtW5bWrVtHv//+e4ZeQM5Me0F2sHf4P4lEZOjDCTXXCsaYSUSrrJdWoZgFwzDwn//8B3v37kV4eDi8Xi98Ph/69euH7du3o3v37vB6vYXucBZtznQnMa/XC8YYfD4funfvjhUrVqB8+fK2hDMsLAxt27ZF8+bNoZSylYJOLRLnHHv27MGZM2ewadMmvPTSS/jrX/+KsmXLwufzwePx2KZUi8YCb60HOnv2LAzDQLVq1VCiRAlbK6THV7sIhmEUZHcyZbUHWmWd1CMynBXm8/k6hMJAGvUnTpzw0+XUqFGDFi5ceEN2rg8MCg4fPkzdu3e3361ixYr0zDPP0Pz582nkyJEUFRXlF3G6XC5ijNms68xLzZ8/n3r06GFHo0IICgsLswvFzlvXzcaNG0dSSrubayFgbWkxX4fAM8P0WamMiMJM0zycHYh0DkIfglamTBkaN26cnbfJbQRVWFrg6Q4ezZo185NFzJ49m7Zs2WLrfnSRFQBt27aNpJT2rlrntXfvXnrqqafs/fJhYWG2DikQQA888EChWYQO83WYiMIsrLCg56VKKSdnlZXWgztlyhSKjIykv//9735njd7Ip/cELhInAN555x0/WcTixYspPT2d6tata6srb7vtNkpNTfXLjwXLFv/yyy+2Togx5sdGmqU6d+4ccg+lgjriQEo5OfDcVB7Ew56f1VnxQgikpqYiOjoaP//8M9544w1UrVrV7xyronBpfXF6ejoA4Ouvv7Z9nXbt2sHn8+Hll19GtWrV7OhuypQpiIiI8DuiwLnLRPtbCQkJWLx4MRYsWICyZcvC4/Fk6BuZ0y08+b1/QClFpmnOz1I/n5NDdwvyLNHrbcrmzZtnR2WMMfrqq6+oWbNm9Je//MX2gd57772QGcNZdjlw4AC1aNHCzo5rBrr77rsLBQNld+huoAuvv56ZXS7I5/Pd8MdfZrcthnOOlJQUjB071s5tPf7440hKSsIPP/yApKQkdO3aFRs2bMBTTz1ld0cNhd30GSQ1atTAmjVrcP/999v5J8YYqlSpUpj2wTELExkwE5hxlpZztEQp9ZoQory6+gY8mCkrypc+7vLVV1/F8ePH4XK5EB0djZdeegnJyclYs2YNatWqhcqVK1/z4beGYcA0TYSHh2PBggWoVKkSJk2aBAB2C+XrPQxCCK6UOi2EWGJhQ2YKIMYYWaWNiz6fbzbn/B/W2QgcN9Gls+n79u3D22+/DbfbDa/XiwkTJqBSpUqoVKmSXxY4NwtKb7z0+Xx48803wTnH5MmT7X1m1/N4CCJSAAyl1GwhxEXnac3IrGRh2TgCUEkplQgg0trGy24WAOljEO655x6sWLECnHMkJCRgx44d9mnOgfv68+rwFyEEtmzZghYtWlzXnbd09ShvAEjlnNcGcMI68lJl5QPB+gBnjB0H8BHnPANt3QzgWbZsGVasWAG32w2lFKZMmYKwsDC75pTXvp+uE0op0bJly8JwSo+05v4jCws8EDyZFk0dLFRNKfUrgDDrbPkizUJ60jweDxo1aoSDBw9CSol+/fph0aJF1+TnXKsJvc6mS0uKPZzzBABHgrFPUAYKYKHfAXzAr76NvBnYRwiBqVOnIikpCZxzREVF4Y033rDP2CjIPffXmX04gA8sDARlnyxlGw4WirN8oeiizEL6+O0jR46gfv36SE9Ph8/nw2uvvYZ//OMf1/2QmOvAPpcs3+d0ZuyTKQNpFlq3bp1gjJ0ioolFnYV0v59//vOfuHTpEqSUSEhIwOjRozNrbVJkiZhzzoloImPslIUBld0hqpkNKrM+E2YdCVXdOhKKF0XHeevWrWjZsqXdbuXbb79Fp06dCsz3KQSLSFlHOR0SQtQD4NH1ukzNbTaRAVn0lUZEoywwUVEbOH2uqxACw4YNAwA88sgjNxV4AjqPjWKMpVlzn+V88xDCS0lEwuVyfamUWiKEEEqpImPKtNR25swZ6NatG2699RYsXrwYEydO9NN2o+gnT6U1t0tcLteXWuqc7eLLgW/FOecjlFLnOOfMylLe8H6PVvWFh4fD4/Hg+efHIiXlAuLi4vyq6kXddHHOmTW3IxwBVLaXEWKSS1mIPElEIwDMk1KaOQBgoQSPEAIXL17E3/72N8TExGDhwgXYtm077rmnu23SbpJLcc4NACOsOQ6JfZDTrqy6FiKlXMg5H5jTLUCFLeJKTU1Fly5dsHXrVgBAuXLlsH79etSpU+dmcpz1Md4fCyHuD1bvygsT5qzWc875k0qp34UQxo1oynSmd/v27di6dSsiIyNRokQJuz3uTeMxX426DKXU75zzJy3TlSP/luewXqOjsgtSygcsZ5qoEBRurqVkcfDgQbsn85UrV1ChQgU0btzY1gIV9YQhAFJKSSnlA4yxC6FEXbllIB2VGW63ewsRjRJCiJxQXmG69u3bB1i1L5fLhRkzZiAmJsaOzIryxRgzhRCCiEZZc2mE6vfkCkD6jxORYRjGu6ZpfsA5dxGReSPlfYCrTcGVUoiNjcWqVavQs2fPmyLrTEQm59xlmuYHhmG8m1O/J9cAcvhDYtOmTU8qpb6z/CHzRgndL1++jI0bN6JmzZpYt24dOnToAK/XezOYLu00f7dp06Ynrf1dMjda19w8jM4XxCilNnPO65imKTnnorCrDXft2oWnn34aixcvRqVKlW6KYqlSShqGIZRS+zjnrQFcyKpQmu8A0iCy8kS3KKU2cc4rSSklY0wUZrH82bNnERYWhujo6JsiZCcinWk+wTlvwxj7Xc9dbtX2efFwusNHPcMw1nLOyxZmEDn9oCDnQBRl8JwxTbNjWFjY3pwkC/MdQM4ko9frbSKEWM05L13YmSjgCKOiDp7zUsoubrd7Z26c5nwDkBNERNREKbWSc162sPtEN4nPc4Zz3o0xlqfgQV7XsnR4zxjbyTnvqJQ6bhiGuJFC/KIUbVngOc4575gf4EF+FEMdINrr9XrvVEr9cqOE+EUwVP/F6/XeyRjbmx/gQX5V0y0QiYiIiEOXL1++Uym1RoPoRit73GjlCQd41ly+fPnOiIiIQ5bDbObXnuf8fCGhSx9Kqfc450OklLqtCS+e8jzfRcqEEEwpNZNz/rReyHkRbRUoAwXUzTgAKYQYKqUcwRiTQghebNLy3GRxxpiUUo4QQgzVyon8BE++M1CAOJ8zxqTX620rhJjNOa8pr7ZB5TfTtul8qKgrK0w/IKUc5Ha7N1rlCZXTynqhBVCQMD8WwNsAHgSA4lD/2kN068v5uKomPJdfznKhAJDTL7L+/bBSahLnvJzFRqzYNwrJ1yGLdZI5588yxj4KHNsiC6BAk0ZEVQC8AWAgru7RMnG17XCxWctorqQQQld8PwbwHGPsWEGarEIBoECTZv27l1LqNc55nWIgZQ4cq5L+AmPsi8AxxHVqXXa9B8jJRpFSylGMsTGc89ibGUhBgHOOiCYLId5ijKVeT9YpVAAK5hulpqZWCQsLexbAYM55iZsJSEGAcwXA//N4PJMiIyOPXS9fp9ADyMFGwmHWbgMwUin1MOc82gKSJCLGi5gGQymlrAOGhfX1Jc75RwCmMcZ+c/RnltebdQotgIKZNevrWwA8oZR6hHNeCf87ece0Psdv4IhKMcYMx2lAJzjnHwKYZfXmQWExVzcMgAIks8wBpBgAfZVSj1qSTFispKzDQAo9mDRoAHAhBHcw0GbO+VwAS6wtNho4lFvV4E0LoAAgcWe04fV6m7tcrv5KqXs55zUDzgQzrXe77nklnbexgGA4La9S6gDnfKnP51vkdru3Bxw7oQozcG4oAAWaNiedE1G4aZqtOec9AHRhjCU4/WwHoPT7amCx/Nio57gRCBgiAhH9CmC1Umq5YRibGWPpmb3bjXCxGzhaycBKFuXXB3CnUqo9gCac88oI3lTKb7IDxoNldWJfkJ9hQgiWiXN8HMBOzvk6AOsB7HFGUDcS2xQpAAVhJRaYUCOiSAC1pJQNhRANlVJ1iag6gDghRCTytstZKoDTjLFDnPOfpZS7hRC7ASQxxlKDnIxENxrbFEkAZdKSj1s+hwzymQgA8aZpVjMMo5qUsipjrBKA8gBiAZQkokjGmFsfa2QVgL0WEC4COAfgTyI6IYQ4aprmEcMwjgD4w+rslSHHZT2Xyq5l3I12/X+AwTiS8iB3WAAAAABJRU5ErkJggg==',
);
Uint8List _resolvedSplashLogoBytes = _cloudGuardSplashLogoBytes;

Future<void> _predecodeMemoryImage(Uint8List bytes) async {
  final completer = Completer<void>();
  try {
    final stream = MemoryImage(bytes).resolve(ImageConfiguration.empty);
    late ImageStreamListener listener;
    listener = ImageStreamListener(
      (image, synchronousCall) {
        try {
          stream.removeListener(listener);
        } catch (_) {}
        if (!completer.isCompleted) {
          completer.complete();
        }
      },
      onError: (_, _) {
        try {
          stream.removeListener(listener);
        } catch (_) {}
        if (!completer.isCompleted) {
          completer.complete();
        }
      },
    );
    stream.addListener(listener);
    await completer.future.timeout(
      const Duration(milliseconds: 250),
      onTimeout: () {},
    );
  } catch (_) {}
}

Future<void> _prewarmLauncherSplashLogo() async {
  if (Platform.isAndroid) {
    try {
      final nativeBytes = await const MethodChannel('site.cloudguard/downloads')
          .invokeMethod<Uint8List>('getLauncherIconBytes')
          .timeout(const Duration(milliseconds: 250));
      if (nativeBytes != null && nativeBytes.length > 64) {
        _resolvedSplashLogoBytes = nativeBytes;
      }
    } catch (_) {
      // Fallback to embedded CloudGuard Shark PNG.
    }
  }
  await _predecodeMemoryImage(_resolvedSplashLogoBytes);
}

SystemUiOverlayStyle _cloudGuardOverlayStyle(Brightness brightness) {
  final isDark = brightness == Brightness.dark;
  return SystemUiOverlayStyle(
    statusBarColor: isDark ? const Color(0xFF0A0A0A) : const Color(0xFFFFFFFF),
    statusBarIconBrightness: isDark ? Brightness.light : Brightness.dark,
    statusBarBrightness: isDark ? Brightness.dark : Brightness.light,
    systemNavigationBarColor: isDark ? const Color(0xFF0A0A0A) : const Color(0xFFFFFFFF),
    systemNavigationBarIconBrightness: isDark ? Brightness.light : Brightness.dark,
  );
}

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await _prewarmLauncherSplashLogo();
  SystemChrome.setSystemUIOverlayStyle(
    _cloudGuardOverlayStyle(
      WidgetsBinding.instance.platformDispatcher.platformBrightness,
    ),
  );
  runApp(const CloudGuardApp());
}

class CloudGuardApp extends StatelessWidget {
  const CloudGuardApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'CloudGuard',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        brightness: Brightness.dark,
        scaffoldBackgroundColor: const Color(0xFF0A0A0C),
        colorScheme: const ColorScheme.dark(
          primary: Color(0xFFFFFFFF),
          onPrimary: Color(0xFF171717),
          secondary: Color(0xFFE5E5E5),
          onSecondary: Color(0xFF171717),
          surface: Color(0xFF171717),
          onSurface: Color(0xFFFAFAFA),
          error: Color(0xFFF87171),
        ),
        textSelectionTheme: const TextSelectionThemeData(
          cursorColor: Color(0xFFFFFFFF),
          selectionColor: Color(0x40FFFFFF),
          selectionHandleColor: Color(0xFFFFFFFF),
        ),
        snackBarTheme: const SnackBarThemeData(
          backgroundColor: Color(0xFF171717),
          contentTextStyle: TextStyle(color: Color(0xFFFAFAFA)),
        ),
        useMaterial3: true,
      ),
      home: const CloudGuardWebShell(),
    );
  }
}

class _PickedFileEntry {
  const _PickedFileEntry({
    required this.name,
    required this.pathOrUri,
    required this.mimeType,
  });

  final String name;
  final String pathOrUri;
  final String? mimeType;
}

class _CachedGalleryAccess {
  const _CachedGalleryAccess({
    required this.payload,
    required this.expiresAtMs,
  });

  final Map<String, dynamic> payload;
  final int expiresAtMs;
}

class _FastScrollSection {
  const _FastScrollSection({
    required this.frac,
    required this.label,
  });

  final double frac;
  final String label;
}

class CloudGuardWebShell extends StatefulWidget {
  const CloudGuardWebShell({super.key});

  @override
  State<CloudGuardWebShell> createState() => _CloudGuardWebShellState();
}

class _CloudGuardWebShellState extends State<CloudGuardWebShell>
    with WidgetsBindingObserver {
  static const Color _bgDark = Color(0xFF0A0A0A);
  static const Color _emerald = Color(0xFF10B981);
  static final Uri _initialUri = Uri.parse('https://cloudguard.site');
  static const MethodChannel _nativeThumbChannel =
      MethodChannel('site.cloudguard/native_thumb');
  static const MethodChannel _downloadsChannel =
      MethodChannel('site.cloudguard/downloads');
  static const MethodChannel _shareChannel =
      MethodChannel('site.cloudguard.cloudguard_mobile/share');
  static const MethodChannel _googleAuthChannel =
      MethodChannel('site.cloudguard.cloudguard_mobile/google_auth');
  static const MethodChannel _transfersChannel =
      MethodChannel('site.cloudguard.cloudguard_mobile/transfers');
  static const EventChannel _transferEventsChannel =
      EventChannel('site.cloudguard.cloudguard_mobile/transfer_events');

  /// Standard Chrome mobile User-Agent (without `; wv`) with `CloudGuardApp/1.0.0`
  /// so Google OAuth, Cloudflare Turnstile, Cashfree checkout, and device session identification work natively.
  static const String _chromeMobileUserAgent =
      'Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 '
      '(KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 CloudGuardApp/1.0.0';

  static const String _webBridgeScriptTemplate = r'''
window.__CG_NATIVE_APP__ = true;
(function() {
  // --- 0. Viewport Lock, Anti-Overdraw & 120Hz Scroll Stylesheet + Toast Cleanup ---
  var VIEWPORT_CONTENT = 'width=device-width, initial-scale=1.0, maximum-scale=1.0, minimum-scale=1.0, user-scalable=no, viewport-fit=cover';

  function ensureViewportLock() {
    try {
      var targetHead = document.head || document.documentElement;
      if (!targetHead) return;
      var metas = document.querySelectorAll('meta[name="viewport"]');
      if (metas && metas.length > 0) {
        for (var i = 0; i < metas.length; i++) {
          if (i === 0) {
            if (metas[0].getAttribute('content') !== VIEWPORT_CONTENT) {
              metas[0].setAttribute('content', VIEWPORT_CONTENT);
            }
          } else if (metas[i].parentNode) {
            metas[i].parentNode.removeChild(metas[i]);
          }
        }
      } else {
        var meta = document.createElement('meta');
        meta.setAttribute('name', 'viewport');
        meta.setAttribute('content', VIEWPORT_CONTENT);
        targetHead.appendChild(meta);
      }
    } catch (e) {}
  }

  function ensurePerfStyle() {
    try {
      var targetHead = document.head || document.documentElement;
      if (!targetHead) return;
      if (!document.getElementById('cg-native-perf')) {
        var perfStyle = document.createElement('style');
        perfStyle.id = 'cg-native-perf';
        perfStyle.textContent = [
          '* { backdrop-filter: none !important; -webkit-backdrop-filter: none !important; }',
          'img { content-visibility: auto; decoding: async; }',
          'html, body, .overflow-y-auto, .overflow-auto, [data-scroll-container] { -webkit-overflow-scrolling: touch; }'
        ].join('\n');
        targetHead.appendChild(perfStyle);
      }
      if (!document.getElementById('cg-native-app-feel')) {
        var appStyle = document.createElement('style');
        appStyle.id = 'cg-native-app-feel';
        appStyle.textContent = [
          'html, body { overscroll-behavior-y: none; touch-action: pan-x pan-y; overflow-x: clip !important; transform: none !important; -webkit-tap-highlight-color: transparent; }',
          'button, a, nav, header, [role="button"], .select-none { -webkit-touch-callout: none; user-select: none; -webkit-user-select: none; }',
          'input, textarea, [contenteditable="true"] { user-select: text; -webkit-user-select: text; -webkit-touch-callout: default; }',
          '.cf-turnstile, [data-sitekey], iframe[src*="challenges.cloudflare.com"], form div.min-h-\\[65px\\], form div.flex.flex-col.items-center.justify-center:has(> div.min-h-\\[65px\\]), div:has(> .cf-turnstile), div:has(> iframe[src*="challenges.cloudflare.com"]) { display: none !important; visibility: hidden !important; height: 0 !important; min-height: 0 !important; margin: 0 !important; padding: 0 !important; overflow: hidden !important; pointer-events: none !important; }'
        ].join('\n');
        targetHead.appendChild(appStyle);
      }
      if (!document.getElementById('cg-pinned-header-guard')) {
        var hdrStyle = document.createElement('style');
        hdrStyle.id = 'cg-pinned-header-guard';
        hdrStyle.textContent = [
          'html, body { overflow-x: clip !important; transform: none !important; }',
          'header.fixed.top-0 { position: fixed !important; top: 0 !important; right: 0 !important; z-index: 30 !important; visibility: visible !important; opacity: 1 !important; transform: none !important; }',
          '@media (max-width: 767px) { header.fixed.top-0 { left: 0 !important; right: 0 !important; width: 100% !important; } }',
          'header.sticky.top-0, nav.sticky.top-0 { position: sticky !important; top: 0 !important; z-index: 50 !important; visibility: visible !important; opacity: 1 !important; }'
        ].join('\n');
        targetHead.appendChild(hdrStyle);
      }
      if (!document.getElementById('cg-native-transitions')) {
        var transStyle = document.createElement('style');
        transStyle.id = 'cg-native-transitions';
        transStyle.textContent = [
          '@keyframes cgFloatingPillIn { from { opacity: 0; } to { opacity: 1; } }',
          'div.fixed.bottom-6.left-1\\/2 { animation: cgFloatingPillIn 160ms ease both !important; will-change: opacity; }',
          'div.origin-top-right, div.origin-bottom-right { transition-duration: 160ms !important; transition-timing-function: cubic-bezier(0.05, 0.7, 0.1, 1.0) !important; }',
          'button, [role="button"], a { transition: transform 110ms cubic-bezier(0.2, 0, 0, 1), opacity 110ms ease; }',
          'button:not(:disabled):active, [role="button"]:not([aria-disabled="true"]):active { transform: scale(0.97); }',
          '@media (max-width: 767px) {',
          '  aside.fixed.left-0.top-0 { will-change: transform; }',
          '  aside.fixed.left-0.top-0.translate-x-0:not(.cg-dragging) { transition: transform 220ms cubic-bezier(0.05, 0.7, 0.1, 1.0) !important; transform: translate3d(0, 0, 0) !important; }',
          '  aside.fixed.left-0.top-0.-translate-x-full:not(.cg-dragging) { transition: transform 180ms cubic-bezier(0.3, 0.0, 0.8, 0.15) !important; transform: translate3d(-100%, 0, 0) !important; }',
          '}',
          '#cg-mobile-sidebar-backdrop { position: fixed; inset: 0; z-index: 45; background: rgba(0, 0, 0, 0.48); opacity: 0; pointer-events: none; transition: opacity 180ms cubic-bezier(0.3, 0.0, 0.8, 0.15); will-change: opacity; }',
          '#cg-mobile-sidebar-backdrop.cg-open { opacity: 1; pointer-events: auto; transition: opacity 220ms cubic-bezier(0.05, 0.7, 0.1, 1.0); }',
          '@media (min-width: 768px) { #cg-mobile-sidebar-backdrop { display: none !important; } }'
        ].join('\n');
        targetHead.appendChild(transStyle);
      }
      if (!document.getElementById('cg-floating-bar-fix')) {
        var fbStyle = document.createElement('style');
        fbStyle.id = 'cg-floating-bar-fix';
        fbStyle.textContent = [
          'div.fixed.bottom-6.left-1\\/2 {',
          '  left: 50% !important;',
          '  right: auto !important;',
          '  bottom: calc(20px + env(safe-area-inset-bottom, 0px)) !important;',
          '  translate: none !important;',
          '  transform: translate3d(-50%, 0, 0) !important;',
          '  margin-left: 0 !important;',
          '  margin-right: 0 !important;',
          '  max-width: calc(100vw - 24px) !important;',
          '  width: max-content !important;',
          '  justify-content: center !important;',
          '}'
        ].join('\n');
        targetHead.appendChild(fbStyle);
      }
      if (!document.getElementById('cg-drag-multiselect')) {
        var msStyle = document.createElement('style');
        msStyle.id = 'cg-drag-multiselect';
        msStyle.textContent = [
          'body.cg-drag-selecting, body.cg-drag-selecting * { user-select: none !important; -webkit-user-select: none !important; -webkit-touch-callout: none !important; }',
          'main div.group, main div.group *, main tbody tr, main tbody tr *, main div.divide-y > div, main div.divide-y > div * { -webkit-touch-callout: none !important; }'
        ].join('\n');
        targetHead.appendChild(msStyle);
      }
      if (!document.getElementById('cg-mobile-ui-polish')) {
        var polishStyle = document.createElement('style');
        polishStyle.id = 'cg-mobile-ui-polish';
        polishStyle.textContent = [
          '[data-cg-pwa-hidden="1"] { display: none !important; }',
          'body:not(.cg-multiselect-active) main div[title="Select item"],',
          'body:not(.cg-multiselect-active) main div[title="Select file"],',
          'body:not(.cg-multiselect-active) main div[title="Select folder"],',
          'body:not(.cg-multiselect-active) main div[title="Select all files"],',
          'body:not(.cg-multiselect-active) main button[title="Select"],',
          'body:not(.cg-multiselect-active) main div[title="Select"],',
          'body:not(.cg-multiselect-active) main button[aria-label^="Select "],',
          'body:not(.cg-multiselect-active) main div[aria-label^="Select "],',
          'body:not(.cg-multiselect-active) main div.divide-y div.flex.items-center.gap-3 > div.w-5.h-5.rounded {',
          '  display: none !important;',
          '  opacity: 0 !important;',
          '  pointer-events: none !important;',
          '}',
          'body:not(.cg-multiselect-active) main table thead th:first-child:has(div[title="Select all files"]),',
          'body:not(.cg-multiselect-active) main table tbody td:first-child:has(div[title="Select file"]) {',
          '  display: none !important;',
          '}',
          'body.cg-multiselect-active main div[title="Select item"],',
          'body.cg-multiselect-active main div[title="Select file"],',
          'body.cg-multiselect-active main div[title="Select folder"],',
          'body.cg-multiselect-active main button[title="Select"],',
          'body.cg-multiselect-active main div[title="Select"],',
          'body.cg-multiselect-active main button[aria-label^="Select "],',
          'body.cg-multiselect-active main div[aria-label^="Select "],',
          'body.cg-multiselect-active main div.divide-y div.flex.items-center.gap-3 > div.w-5.h-5.rounded {',
          '  opacity: 1 !important;',
          '  pointer-events: auto !important;',
          '}',
          'main button[title="More options"],',
          'main button[aria-label="More options"] {',
          '  background: transparent !important;',
          '  background-color: transparent !important;',
          '  border: none !important;',
          '  border-color: transparent !important;',
          '  box-shadow: none !important;',
          '  backdrop-filter: none !important;',
          '  -webkit-backdrop-filter: none !important;',
          '  width: auto !important;',
          '  height: auto !important;',
          '  min-width: 28px !important;',
          '  min-height: 28px !important;',
          '  padding: 4px !important;',
          '  border-radius: 9999px !important;',
          '  color: rgba(23, 23, 23, 0.75) !important;',
          '}',
          'html.dark main button[title="More options"],',
          'html.dark main button[aria-label="More options"] {',
          '  color: rgba(255, 255, 255, 0.75) !important;',
          '}',
          'main button[title="More options"] svg,',
          'main button[aria-label="More options"] svg {',
          '  color: currentColor !important;',
          '  stroke: currentColor !important;',
          '}',
          'main button[title="More options"]:active,',
          'main button[aria-label="More options"]:active {',
          '  background: rgba(115, 115, 115, 0.14) !important;',
          '}'
        ].join('\n');
        targetHead.appendChild(polishStyle);
      }
      if (!document.getElementById('cg-unified-lightbox-style')) {
        var lbStyle = document.createElement('style');
        lbStyle.id = 'cg-unified-lightbox-style';
        lbStyle.textContent = [
          '#cg-fullscreen-media-lightbox { position: fixed !important; inset: 0 !important; width: 100vw !important; height: 100vh !important; z-index: 99999; background: #000000 !important; display: flex; flex-direction: column; touch-action: none; user-select: none; -webkit-user-select: none; overflow: hidden !important; opacity: 0; transition: opacity 180ms cubic-bezier(0.05, 0.7, 0.1, 1.0); }',
          '#cg-fullscreen-media-lightbox.cg-lb-visible { opacity: 1; }',
          '.cg-lb-top-bar { position: fixed; top: 0; left: 0; right: 0; z-index: 30; display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px clamp(10px, 3vw, 18px); min-height: 48px; background: linear-gradient(180deg, rgba(0,0,0,0.82) 0%, rgba(0,0,0,0.35) 65%, rgba(0,0,0,0) 100%); transition: opacity 180ms ease, transform 180ms cubic-bezier(0.2, 0, 0, 1); will-change: opacity, transform; }',
          '.cg-lb-bottom-bar { position: fixed; bottom: 0; left: 0; right: 0; z-index: 30; display: flex; align-items: center; justify-content: center; gap: 8px; padding: 14px 16px calc(env(safe-area-inset-bottom, 0px) + 12px) 16px; background: linear-gradient(0deg, rgba(0,0,0,0.78) 0%, rgba(0,0,0,0) 100%); pointer-events: none; transition: opacity 180ms ease, transform 180ms cubic-bezier(0.2, 0, 0, 1); will-change: opacity, transform; }',
          '.cg-lb-chrome-hidden { opacity: 0 !important; pointer-events: none !important; }',
          '#cg-fullscreen-media-lightbox.cg-lb-immersive .cg-lb-top-bar, #cg-fullscreen-media-lightbox .cg-lb-top-bar.cg-lb-chrome-hidden { opacity: 0 !important; transform: translate3d(0, -14px, 0) !important; pointer-events: none !important; }',
          '#cg-fullscreen-media-lightbox.cg-lb-immersive .cg-lb-bottom-bar, #cg-fullscreen-media-lightbox .cg-lb-bottom-bar.cg-lb-chrome-hidden { opacity: 0 !important; transform: translate3d(0, 14px, 0) !important; pointer-events: none !important; }',
          '#cg-fullscreen-media-lightbox.cg-lb-immersive .cg-lb-loading-pill, #cg-fullscreen-media-lightbox .cg-lb-loading-pill.cg-lb-chrome-hidden, #cg-fullscreen-media-lightbox.cg-lb-immersive .cg-lb-retry-pill, #cg-fullscreen-media-lightbox .cg-lb-retry-pill.cg-lb-chrome-hidden { opacity: 0 !important; transform: translate3d(-50%, 14px, 0) !important; pointer-events: none !important; }',
          'div.fixed.inset-0.z-50 > div.absolute.top-3, div.fixed.inset-0.z-50 > div.absolute.bottom-3 { transition: opacity 180ms ease, transform 180ms cubic-bezier(0.2, 0, 0, 1) !important; will-change: opacity, transform; }',
          '.cg-photos-immersive > div.absolute.top-3 { opacity: 0 !important; transform: translate3d(0, -14px, 0) !important; pointer-events: none !important; }',
          '.cg-photos-immersive > div.absolute.bottom-3 { opacity: 0 !important; transform: translate3d(0, 14px, 0) !important; pointer-events: none !important; }',
          '.cg-photos-immersive > button[aria-label="Previous item"], .cg-photos-immersive > button[aria-label="Next item"] { opacity: 0 !important; pointer-events: none !important; }',
          'div.fixed.inset-0.z-50 button[aria-label="Previous item"], div.fixed.inset-0.z-50 button[aria-label="Next item"], div.fixed.inset-0.z-50 button[title*="Previous"], div.fixed.inset-0.z-50 button[title*="Next"], div.fixed.inset-0.z-50 button.top-1\\/2.-translate-y-1\\/2 { display: none !important; pointer-events: none !important; }',
          '.cg-photos-peek-slide { position: fixed; inset: 0; display: flex; align-items: center; justify-content: center; pointer-events: none; z-index: 15; padding: 8px; will-change: transform; visibility: hidden; }',
          '.cg-photos-peek-slide img { max-width: 100%; max-height: 80vh; object-fit: contain; border-radius: 8px; box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.7); }',
          '.cg-lb-btn { width: 38px; height: 38px; border-radius: 9999px; border: 1px solid rgba(255,255,255,0.16); background: rgba(24,24,27,0.78); color: #f4f4f5; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; flex-shrink: 0; padding: 0; }',
          '.cg-lb-btn-danger:active { background: rgba(220,38,38,0.85); }',
          '.cg-lb-title-wrap { min-width: 0; flex: 1; display: flex; align-items: center; gap: 8px; overflow: hidden; }',
          '.cg-lb-title { color: #f4f4f5; font-size: 14px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
          '.cg-lb-counter { color: #a1a1aa; font-size: 12px; font-weight: 600; flex-shrink: 0; background: rgba(255,255,255,0.1); padding: 2px 8px; border-radius: 9999px; }',
          '.cg-lb-meta-pill { color: #d4d4d8; font-size: 12px; font-weight: 500; background: rgba(24,24,27,0.72); border: 1px solid rgba(255,255,255,0.12); padding: 4px 12px; border-radius: 9999px; }',
          '.cg-lb-stage { position: fixed !important; inset: 0 !important; width: 100vw !important; height: 100vh !important; overflow: hidden !important; will-change: transform; }',
          '.cg-lb-stage.cg-stage-rest { transform: translate3d(0px, 0px, 0px) !important; }',
          '.cg-lb-slide { position: absolute !important; top: 0 !important; left: 0 !important; right: auto !important; bottom: auto !important; width: 100vw !important; height: 100vh !important; display: flex !important; align-items: center !important; justify-content: center !important; overflow: hidden !important; will-change: transform; }',
          '#cg-fullscreen-media-lightbox .cg-lb-img:not([data-cg-lb-zoomed="1"]) { position: static !important; inset: auto !important; margin: 0 !important; padding: 0 !important; width: auto !important; height: auto !important; max-width: 100vw !important; max-height: 100vh !important; object-fit: contain !important; clip: auto !important; clip-path: none !important; transform: none !important; transform-origin: center center !important; flex-shrink: 0 !important; touch-action: none; display: block; content-visibility: visible !important; }',
          '#cg-fullscreen-media-lightbox .cg-lb-img[data-cg-lb-zoomed="1"] { position: static !important; inset: auto !important; margin: 0 !important; padding: 0 !important; width: auto !important; height: auto !important; max-width: 100vw !important; max-height: 100vh !important; object-fit: contain !important; clip: auto !important; clip-path: none !important; transform-origin: center center !important; flex-shrink: 0 !important; will-change: transform; touch-action: none; display: block; content-visibility: visible !important; }',
          '.cg-recovered-thumb { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; border-radius: inherit; z-index: 5; pointer-events: none; content-visibility: visible !important; }',
          '[data-cg-suppressed-modal="1"] { opacity: 0 !important; visibility: hidden !important; pointer-events: none !important; }',
          '.cg-lb-stage, .cg-lb-slide, .cg-photos-peek-slide img, div.fixed.inset-0 img { content-visibility: visible !important; clip: auto !important; clip-path: none !important; }',
          '.cg-lb-loading-pill { position: absolute; bottom: 56px; left: 50%; transform: translate3d(-50%, 0, 0); z-index: 25; display: inline-flex; align-items: center; gap: 8px; padding: 6px 12px; border-radius: 9999px; background: rgba(24,24,27,0.86); border: 1px solid rgba(255,255,255,0.16); color: #e4e4e7; font-size: 12px; font-weight: 500; pointer-events: none; transition: opacity 180ms ease, transform 180ms cubic-bezier(0.2, 0, 0, 1); will-change: opacity, transform; }',
          '.cg-lb-retry-pill { position: absolute; bottom: 56px; left: 50%; transform: translate3d(-50%, 0, 0); z-index: 26; display: inline-flex; align-items: center; gap: 8px; padding: 7px 14px; border-radius: 9999px; background: rgba(24,24,27,0.92); border: 1px solid rgba(239,68,68,0.45); color: #fecaca; font-size: 12px; font-weight: 600; cursor: pointer; pointer-events: auto; transition: opacity 180ms ease, transform 180ms cubic-bezier(0.2, 0, 0, 1); will-change: opacity, transform; }',
          '.cg-lb-spin { width: 14px; height: 14px; border-radius: 9999px; border: 2px solid rgba(16,185,129,0.28); border-top-color: #10b981; animation: cgLbSpin 700ms linear infinite; }',
          '@keyframes cgLbSpin { to { transform: rotate(360deg); } }',
          '.cg-lb-video-play { position: absolute; z-index: 20; width: 68px; height: 68px; border-radius: 9999px; border: 2px solid rgba(255,255,255,0.28); background: rgba(16,185,129,0.92); color: #052e16; display: flex; align-items: center; justify-content: center; box-shadow: 0 12px 30px rgba(0,0,0,0.55); cursor: pointer; }',
          '.cg-lb-placeholder-icon { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; color: #71717a; }',
          '.cg-lb-confirm-backdrop { position: absolute; inset: 0; z-index: 50; background: rgba(0,0,0,0.72); display: flex; align-items: center; justify-content: center; padding: 20px; }',
          '.cg-lb-confirm-card { width: 100%; max-width: 340px; background: #18181b; border: 1px solid #27272a; border-radius: 16px; padding: 20px; color: #f4f4f5; box-shadow: 0 24px 48px rgba(0,0,0,0.65); }'
        ].join('\n');
        targetHead.appendChild(lbStyle);
      }
      if (!document.getElementById('cg-suppress-web-video')) {
        var vidSuppressStyle = document.createElement('style');
        vidSuppressStyle.id = 'cg-suppress-web-video';
        vidSuppressStyle.textContent = [
          'div.fixed.inset-0.z-50 video, div.fixed.inset-0 video { opacity: 0 !important; visibility: hidden !important; pointer-events: none !important; width: 0 !important; height: 0 !important; }',
          'div.fixed.inset-0.z-50:has(video) .animate-spin { opacity: 0 !important; visibility: hidden !important; }',
          '#cg-video-launching-backdrop { position: fixed; inset: 0; z-index: 100000; background: #000000; display: flex; flex-direction: column; align-items: center; justify-content: center; opacity: 1; pointer-events: auto; }',
          '#cg-video-launching-backdrop img { max-width: 100%; max-height: 100%; object-fit: contain; opacity: 0.72; content-visibility: visible !important; }',
          '#cg-video-launching-backdrop .cg-vid-launch-spin { position: absolute; width: 34px; height: 34px; border-radius: 9999px; border: 3px solid rgba(16,185,129,0.25); border-top-color: #10b981; animation: cgLbSpin 700ms linear infinite; }'
        ].join('\n');
        targetHead.appendChild(vidSuppressStyle);
      }
    } catch (e) {}
  }

  function cleanBrowserPhraseInNode(textNode) {
    try {
      if (!textNode || textNode.nodeType !== 3) return;
      var val = textNode.nodeValue;
      if (val && /in browser/i.test(val)) {
        var cleaned = val.replace(/\s*in browser\b/gi, '');
        if (cleaned !== val) {
          textNode.nodeValue = cleaned;
        }
      }
    } catch (e) {}
  }

  function hideDuplicateDownloadToast(root) {
    try {
      var target = root && root.nodeType === 3 ? root.parentElement : root;
      if (!target) return;

      var candidates = [];
      if (typeof target.closest === 'function') {
        var directStatus = target.closest('[role="status"]');
        if (directStatus) candidates.push(directStatus);
        var directToastCard = target.closest('.pointer-events-auto');
        if (directToastCard) candidates.push(directToastCard);
      }
      if (typeof target.querySelectorAll === 'function') {
        var found = target.querySelectorAll('[role="status"], .pointer-events-auto');
        for (var i = 0; i < found.length; i++) {
          candidates.push(found[i]);
        }
      }

      for (var j = 0; j < candidates.length; j++) {
        var el = candidates[j];
        if (!el || el === document.body || el === document.documentElement) continue;
        if (el.hasAttribute && el.hasAttribute('data-rht-toaster')) continue;
        try {
          if (window.getComputedStyle(el).position === 'fixed') continue;
        } catch (e) {}

        var isStatus = el.getAttribute && el.getAttribute('role') === 'status';
        var parentIsFixed = false;
        try {
          parentIsFixed = !!(el.parentElement && window.getComputedStyle(el.parentElement).position === 'fixed');
        } catch (e) {}
        if (!isStatus && !parentIsFixed) continue;

        var text = (el.textContent || '').trim();
        if (text.length < 300 && /^\s*download started\s*:/i.test(text)) {
          var card = el.parentElement;
          var canHideParent =
            isStatus &&
            card &&
            card !== document.body &&
            card !== document.documentElement &&
            !card.hasAttribute('data-rht-toaster') &&
            window.getComputedStyle(card).position !== 'fixed' &&
            card.querySelectorAll('[role="status"]').length === 1;
          var targetContainer = canHideParent ? card : el;
          targetContainer.style.display = 'none';
        }
      }
    } catch (e) {}
  }

  function sanitizeToastTextNodes(root) {
    try {
      var startNode = root || document.body || document.documentElement;
      if (!startNode) return;
      if (startNode.nodeType === 3) {
        cleanBrowserPhraseInNode(startNode);
        hideDuplicateDownloadToast(startNode);
        return;
      }
      var walker = document.createTreeWalker(startNode, NodeFilter.SHOW_TEXT);
      var node;
      while ((node = walker.nextNode())) {
        cleanBrowserPhraseInNode(node);
      }
      hideDuplicateDownloadToast(startNode);
    } catch (e) {}
  }

  function ensureDomObservers() {
    try {
      if (window.__cgDomObserversAttached || !document.documentElement) return;
      window.__cgDomObserversAttached = true;

      sanitizeToastTextNodes(document.body || document.documentElement);

      if (window.MutationObserver) {
        var domObserver = new MutationObserver(function(mutations) {
          for (var i = 0; i < mutations.length; i++) {
            var m = mutations[i];
            if (m.type === 'characterData') {
              cleanBrowserPhraseInNode(m.target);
              hideDuplicateDownloadToast(m.target);
              continue;
            }
            if (m.type === 'attributes' && m.target) {
              if (m.target.tagName === 'META' && m.target.getAttribute('name') === 'viewport') {
                ensureViewportLock();
              } else if (m.target.tagName === 'VIDEO' || m.target.tagName === 'SOURCE') {
                inspectVideosInTree(m.target);
              } else if (m.target.tagName === 'IMG') {
                if (typeof window.__cgResetImgZoomOnSrc === 'function') {
                  window.__cgResetImgZoomOnSrc(m.target);
                }
                if (typeof window.__cgScanLightboxZoom === 'function') {
                  window.__cgScanLightboxZoom(m.target);
                }
                if (typeof window.__cgReconcileModalLoading === 'function') {
                  var modalOv = m.target.closest && m.target.closest('.fixed.inset-0');
                  if (modalOv) {
                    window.__cgReconcileModalLoading(modalOv);
                    setTimeout(function() {
                      if (modalOv.isConnected) window.__cgReconcileModalLoading(modalOv);
                    }, 150);
                  }
                }
              }
              continue;
            }
            var added = m.addedNodes;
            if (!added) continue;
            for (var j = 0; j < added.length; j++) {
              if (added[j] && added[j].tagName === 'META') {
                ensureViewportLock();
              }
              applyAsyncDecoding(added[j]);
              inspectVideosInTree(added[j]);
              sanitizeToastTextNodes(added[j]);
              if (typeof window.__cgScanLightboxZoom === 'function') {
                window.__cgScanLightboxZoom(added[j]);
              }
              if (added[j] && added[j].nodeType === 1) {
                var nearestModal = added[j].matches && added[j].matches('.fixed.inset-0')
                  ? added[j]
                  : (added[j].closest && added[j].closest('.fixed.inset-0'));
                if (nearestModal && typeof window.__cgReconcileModalLoading === 'function') {
                  window.__cgReconcileModalLoading(nearestModal);
                  setTimeout(function() {
                    if (nearestModal.isConnected) window.__cgReconcileModalLoading(nearestModal);
                  }, 150);
                }
              }
              if (typeof window.__cgAnimateAddedSubtree === 'function') {
                window.__cgAnimateAddedSubtree(added[j]);
              }
              if (typeof window.__cgEnsureSidebarHook === 'function') {
                window.__cgEnsureSidebarHook(added[j]);
              }
            }
            if (typeof window.__cgRestoreOrphanLightboxChrome === 'function') {
              window.__cgRestoreOrphanLightboxChrome();
            }
            if (typeof window.__cgScheduleThumbScan === 'function') {
              window.__cgScheduleThumbScan();
            }
          }
        });
        domObserver.observe(document.documentElement, {
          childList: true,
          subtree: true,
          characterData: true,
          attributes: true,
          attributeFilter: ['src', 'content']
        });
      }
    } catch (e) {}
  }

  ensureViewportLock();
  ensurePerfStyle();
  ensureDomObservers();
  if (typeof document.addEventListener === 'function' && !window.__cgDomReadyHooked) {
    window.__cgDomReadyHooked = true;
    document.addEventListener('DOMContentLoaded', function() {
      ensureViewportLock();
      ensurePerfStyle();
      ensureDomObservers();
      sanitizeToastTextNodes(document.body || document.documentElement);
      if (typeof window.__cgScanLightboxZoom === 'function') {
        window.__cgScanLightboxZoom(document.body || document.documentElement);
      }
      if (typeof window.__cgEnsureSidebarHook === 'function') {
        window.__cgEnsureSidebarHook(document.body || document.documentElement);
      }
    });
  }

  if (window.__cgNativeInstalled) return;
  window.__cgNativeInstalled = true;

  // --- 0a. Native Photo Pinch/Double-Tap Zoom + UI Pinch Guard + Native Back ---
  function isZoomableLightboxImage(el) {
    try {
      if (!el || el.tagName !== 'IMG') return false;
      if (el.getAttribute('aria-hidden') === 'true') return false;
      var cls = String(el.className || '');
      if (cls.indexOf('cg-lb-img') !== -1) {
        return true;
      }
      if (cls.indexOf('blur') !== -1 ||
          cls.indexOf('pointer-events-none') !== -1 ||
          cls.indexOf('opacity-0') !== -1) {
        return false;
      }
      if (!el.closest || !el.closest('.fixed.inset-0')) return false;
      if (el.closest('.border-b.shrink-0')) return false;
      var rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0 && rect.width <= 48 && rect.height <= 48) {
        return false;
      }
      return cls.indexOf('object-contain') !== -1 ||
        cls.indexOf('max-h-[80vh]') !== -1 ||
        cls.indexOf('max-h-[75vh]') !== -1 ||
        (rect.width > 48 && rect.height > 48);
    } catch (e) {
      return false;
    }
  }

  window.__cgRefreshVideoForRetry = function(reqId, fileId) {
    try {
      var k = String(fileId || '').trim();
      if (!k) {
        if (window.CloudGuardVideoNav) {
          window.CloudGuardVideoNav.postMessage(JSON.stringify({
            op: 'retryFreshUrl',
            requestId: String(reqId || ''),
            fileId: '',
            url: ''
          }));
        }
        return;
      }
      window.__cgResolvedMediaCache.delete(k);
      signedUrlMemCache.delete(k);
      inFlightMediaResolutions.delete(k);
      var reg = window.__cgFileRegistry.byId.get(k);
      var isSharedFlag = reg ? Boolean(reg.isShared) : isSharedRouteActive();
      fetchSignedAccessForId(k, isSharedFlag, true).then(function(data) {
        var freshUrl = (data && (data.accessUrl || data.url || (data.file && data.file.url))) || '';
        if (window.CloudGuardVideoNav) {
          window.CloudGuardVideoNav.postMessage(JSON.stringify({
            op: 'retryFreshUrl',
            requestId: String(reqId || ''),
            fileId: k,
            url: freshUrl,
            userAgent: navigator.userAgent || ''
          }));
        }
      }).catch(function() {
        if (window.CloudGuardVideoNav) {
          window.CloudGuardVideoNav.postMessage(JSON.stringify({
            op: 'retryFreshUrl',
            requestId: String(reqId || ''),
            fileId: k,
            url: ''
          }));
        }
      });
    } catch (e) {}
  };

  function setLightboxChromeHidden(modalRoot, hidden) {
    try {
      if (!modalRoot || typeof modalRoot.querySelectorAll !== 'function') return;
      if (modalRoot.id === 'cg-fullscreen-media-lightbox') {
        var bars = modalRoot.querySelectorAll('.cg-lb-top-bar, .cg-lb-bottom-bar, .cg-lb-loading-pill, .cg-lb-retry-pill');
        for (var b = 0; b < bars.length; b++) {
          if (hidden) bars[b].classList.add('cg-lb-chrome-hidden');
          else bars[b].classList.remove('cg-lb-chrome-hidden');
        }
        return;
      }
      var targets = modalRoot.querySelectorAll(
        '.absolute.top-3, .absolute.bottom-3, .border-b.shrink-0, button[aria-label*="Previous"], button[aria-label*="Next"]'
      );
      for (var i = 0; i < targets.length; i++) {
        var el = targets[i];
        if (!el || !el.style) continue;
        el.style.transition = 'opacity 180ms ease';
        if (hidden) {
          el.setAttribute('data-cg-zoom-chrome', '1');
          el.style.opacity = '0';
          el.style.pointerEvents = 'none';
        } else if (el.getAttribute('data-cg-zoom-chrome') === '1') {
          el.removeAttribute('data-cg-zoom-chrome');
          el.style.opacity = '';
          el.style.pointerEvents = '';
        }
      }
    } catch (e) {}
  }

  window.__cgRestoreOrphanLightboxChrome = function() {
    try {
      var hiddenEls = document.querySelectorAll('[data-cg-zoom-chrome="1"]');
      if (!hiddenEls || hiddenEls.length === 0) return;
      for (var i = 0; i < hiddenEls.length; i++) {
        var chrome = hiddenEls[i];
        var modal = chrome.closest && chrome.closest('.fixed.inset-0');
        var hasZoomedImg = false;
        if (modal) {
          var imgs = modal.querySelectorAll('img');
          for (var j = 0; j < imgs.length; j++) {
            if (imgs[j].__cgZoom && imgs[j].__cgZoom.scale > 1.02) {
              hasZoomedImg = true;
              break;
            }
          }
        }
        if (!hasZoomedImg) {
          chrome.removeAttribute('data-cg-zoom-chrome');
          chrome.style.opacity = '';
          chrome.style.pointerEvents = '';
        }
      }
    } catch (e) {}
  };

  function getPanBounds(img, scale) {
    if (!img || !img.complete || img.naturalWidth <= 0) {
      return { maxTx: 0, maxTy: 0 };
    }
    var baseW = img.offsetWidth || (img.getBoundingClientRect().width / Math.max(1, scale));
    var baseH = img.offsetHeight || (img.getBoundingClientRect().height / Math.max(1, scale));
    var containerW = window.innerWidth;
    var containerH = window.innerHeight;
    try {
      var p = img.parentElement;
      while (p && p !== document.body) {
        var cs = window.getComputedStyle(p);
        if (cs.overflow === 'hidden' || cs.overflowX === 'hidden' || cs.overflowY === 'hidden') {
          var pRect = p.getBoundingClientRect();
          if (pRect.width > 0 && pRect.height > 0) {
            containerW = Math.min(containerW, pRect.width);
            containerH = Math.min(containerH, pRect.height);
          }
          break;
        }
        if (p.classList && p.classList.contains('fixed') && p.classList.contains('inset-0')) {
          break;
        }
        p = p.parentElement;
      }
    } catch (e) {}
    return {
      maxTx: Math.max(0, (baseW * scale - containerW) / 2),
      maxTy: Math.max(0, (baseH * scale - containerH) / 2)
    };
  }

  function clampVal(v, minV, maxV) {
    return Math.max(minV, Math.min(maxV, v));
  }

  function clearImgInlineGeometry(img) {
    if (!img || !img.style) return;
    img.removeAttribute('data-cg-lb-zoomed');
    img.style.left = '';
    img.style.right = '';
    img.style.top = '';
    img.style.bottom = '';
    img.style.margin = '';
    img.style.transform = 'none';
  }

  function applyZoomTransform(img, animate) {
    var st = img.__cgZoom;
    if (!st) return;
    if (st.scale <= 1.01) {
      st.scale = 1;
      st.tx = 0;
      st.ty = 0;
      clearImgInlineGeometry(img);
      img.style.transition = animate ? 'transform 200ms cubic-bezier(0.2, 0, 0, 1)' : 'none';
      img.style.touchAction = 'none';
      var modalRootZero = img.closest && (img.closest('#cg-fullscreen-media-lightbox') || img.closest('.fixed.inset-0'));
      setLightboxChromeHidden(modalRootZero, false);
      return;
    }

    var b = getPanBounds(img, st.scale);
    st.tx = clampVal(st.tx, -b.maxTx, b.maxTx);
    st.ty = clampVal(st.ty, -b.maxTy, b.maxTy);

    img.setAttribute('data-cg-lb-zoomed', '1');
    img.style.transformOrigin = 'center center';
    img.style.willChange = 'transform';
    img.style.transition = animate ? 'transform 200ms cubic-bezier(0.2, 0, 0, 1)' : 'none';
    img.style.transform = 'translate3d(' + st.tx.toFixed(2) + 'px, ' + st.ty.toFixed(2) + 'px, 0) scale(' + st.scale.toFixed(4) + ')';
    img.style.touchAction = 'none';

    var modalRoot = img.closest && (img.closest('#cg-fullscreen-media-lightbox') || img.closest('.fixed.inset-0'));
    setLightboxChromeHidden(modalRoot, st.scale > 1.02);
  }

  function resetImgZoom(img, animate) {
    if (!img) return;
    if (!img.__cgZoom) {
      clearImgInlineGeometry(img);
      return;
    }
    var st = img.__cgZoom;
    st.scale = 1;
    st.tx = 0;
    st.ty = 0;
    st.mode = 'idle';
    st.wasMultiTouch = false;
    applyZoomTransform(img, Boolean(animate));
  }

  window.__cgResetImgZoomOnSrc = function(img) {
    if (img && img.__cgZoom) {
      resetImgZoom(img, false);
    }
  };

  function attachLightboxZoom(img) {
    if (!isZoomableLightboxImage(img) || img.__cgZoomAttached) return;
    img.__cgZoomAttached = true;
    img.__cgZoom = {
      scale: 1,
      tx: 0,
      ty: 0,
      mode: 'idle',
      startDist: 0,
      startScale: 1,
      startTx: 0,
      startTy: 0,
      startMidX: 0,
      startMidY: 0,
      cx0: 0,
      cy0: 0,
      panStartX: 0,
      panStartY: 0,
      lastTapAt: 0,
      lastTapX: 0,
      lastTapY: 0,
      movedDuringTap: false,
      wasMultiTouch: false
    };
    img.style.transformOrigin = 'center center';
    clearImgInlineGeometry(img);
    img.style.willChange = 'transform';
    img.style.touchAction = 'none';
    try {
      var wrap = img.parentElement;
      if (wrap && wrap.style &&
          !wrap.classList.contains('inset-0') &&
          !wrap.classList.contains('rounded-2xl') &&
          !wrap.classList.contains('cg-lb-slide') &&
          !(wrap.closest && wrap.closest('#cg-fullscreen-media-lightbox'))) {
        wrap.style.overflow = 'visible';
      }
    } catch (e) {}

    function measureBaseCenter() {
      if (!img.complete || img.naturalWidth <= 0) return false;
      var st = img.__cgZoom;
      var rect = img.getBoundingClientRect();
      if (!rect || rect.width <= 0 || rect.height <= 0) return false;
      st.cx0 = (rect.left + rect.width / 2) - st.tx;
      st.cy0 = (rect.top + rect.height / 2) - st.ty;
      return true;
    }

    function beginPinch(touches) {
      if (!measureBaseCenter()) return;
      var st = img.__cgZoom;
      var t0 = touches[0];
      var t1 = touches[1];
      var dx = t1.clientX - t0.clientX;
      var dy = t1.clientY - t0.clientY;
      st.mode = 'pinch';
      st.wasMultiTouch = true;
      st.movedDuringTap = true;
      st.startDist = Math.max(10, Math.hypot(dx, dy));
      st.startScale = st.scale;
      st.startTx = st.tx;
      st.startTy = st.ty;
      st.startMidX = (t0.clientX + t1.clientX) / 2;
      st.startMidY = (t0.clientY + t1.clientY) / 2;
    }

    img.addEventListener('touchstart', function(e) {
      if (!isZoomableLightboxImage(img)) return;
      var st = img.__cgZoom;
      var touches = e.touches;
      if (!touches || touches.length === 0) return;

      if (touches.length >= 2) {
        e.preventDefault();
        e.stopPropagation();
        beginPinch(touches);
        return;
      }

      st.movedDuringTap = false;
      if (st.scale > 1.02) {
        st.mode = 'pan';
        st.startTx = st.tx;
        st.startTy = st.ty;
        st.panStartX = touches[0].clientX;
        st.panStartY = touches[0].clientY;
        e.stopPropagation();
      } else {
        st.mode = 'idle';
        st.panStartX = touches[0].clientX;
        st.panStartY = touches[0].clientY;
      }
    }, { passive: false });

    img.addEventListener('touchmove', function(e) {
      if (!isZoomableLightboxImage(img)) return;
      var st = img.__cgZoom;
      var touches = e.touches;
      if (!touches || touches.length === 0) return;

      if (touches.length >= 2) {
        e.preventDefault();
        e.stopPropagation();
        if (st.mode !== 'pinch') {
          beginPinch(touches);
        }
        var t0 = touches[0];
        var t1 = touches[1];
        var dist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
        var curMidX = (t0.clientX + t1.clientX) / 2;
        var curMidY = (t0.clientY + t1.clientY) / 2;
        var nextScale = clampVal(st.startScale * (dist / st.startDist), 1.0, 5.0);
        var relX = (st.startMidX - st.cx0 - st.startTx) / st.startScale;
        var relY = (st.startMidY - st.cy0 - st.startTy) / st.startScale;
        st.scale = nextScale;
        st.tx = curMidX - st.cx0 - relX * nextScale;
        st.ty = curMidY - st.cy0 - relY * nextScale;
        applyZoomTransform(img, false);
        return;
      }

      var dx1 = touches[0].clientX - st.panStartX;
      var dy1 = touches[0].clientY - st.panStartY;
      if (Math.hypot(dx1, dy1) > 8) {
        st.movedDuringTap = true;
      }

      if (st.mode === 'pan' && st.scale > 1.02) {
        e.preventDefault();
        e.stopPropagation();
        st.tx = st.startTx + dx1;
        st.ty = st.startTy + dy1;
        applyZoomTransform(img, false);
      } else if (st.wasMultiTouch) {
        e.stopPropagation();
      }
    }, { passive: false });

    img.addEventListener('touchend', function(e) {
      var st = img.__cgZoom;
      var remaining = e.touches ? e.touches.length : 0;

      if (remaining >= 2) {
        e.stopPropagation();
        return;
      }

      if (remaining === 1) {
        if (st.scale > 1.02 || st.wasMultiTouch) {
          e.stopPropagation();
        }
        if (st.scale > 1.02) {
          st.mode = 'pan';
          st.startTx = st.tx;
          st.startTy = st.ty;
          st.panStartX = e.touches[0].clientX;
          st.panStartY = e.touches[0].clientY;
        } else {
          st.mode = 'idle';
        }
        return;
      }

      // All fingers lifted (remaining === 0)
      var shouldStopSwipe = st.scale > 1.02 || st.wasMultiTouch || st.mode === 'pan';
      st.mode = 'idle';

      if (st.scale < 1.05 && st.scale !== 1) {
        st.wasMultiTouch = false;
        resetImgZoom(img, true);
        if (shouldStopSwipe) e.stopPropagation();
        return;
      }

      if (!st.movedDuringTap && !st.wasMultiTouch && e.changedTouches && e.changedTouches.length === 1) {
        var now = Date.now();
        var tap = e.changedTouches[0];
        var tapDist = Math.hypot(tap.clientX - st.lastTapX, tap.clientY - st.lastTapY);
        if (st.lastTapAt > 0 && (now - st.lastTapAt) < 280 && tapDist <= 24) {
          e.preventDefault();
          e.stopPropagation();
          st.lastTapAt = 0;
          if (st.scale > 1.02) {
            resetImgZoom(img, true);
          } else if (measureBaseCenter()) {
            var targetScale = 2.75;
            st.scale = targetScale;
            st.tx = (st.cx0 - tap.clientX) * (targetScale - 1);
            st.ty = (st.cy0 - tap.clientY) * (targetScale - 1);
            applyZoomTransform(img, true);
          }
          st.wasMultiTouch = false;
          return;
        }
        st.lastTapAt = now;
        st.lastTapX = tap.clientX;
        st.lastTapY = tap.clientY;
      }

      st.wasMultiTouch = false;
      if (shouldStopSwipe) {
        e.stopPropagation();
      }
    }, { passive: false });

    img.addEventListener('touchcancel', function() {
      var st = img.__cgZoom;
      if (!st) return;
      st.mode = 'idle';
      st.wasMultiTouch = false;
      if (st.scale < 1.05) {
        resetImgZoom(img, true);
      }
    });
  }

  window.__cgScanLightboxZoom = function(root) {
    try {
      var target = root || document.body;
      if (!target) return;
      if (target.tagName === 'IMG') {
        attachLightboxZoom(target);
        return;
      }
      if (typeof target.querySelectorAll === 'function') {
        var imgs = target.querySelectorAll('img');
        for (var i = 0; i < imgs.length; i++) {
          attachLightboxZoom(imgs[i]);
        }
        var modals = target.querySelectorAll('.fixed.inset-0');
        for (var j = 0; j < modals.length; j++) {
          if (typeof window.__cgAttachViewModalSwipe === 'function') {
            window.__cgAttachViewModalSwipe(modals[j]);
          }
          if (typeof window.__cgAttachPhotosLightboxSwipe === 'function') {
            window.__cgAttachPhotosLightboxSwipe(modals[j]);
          }
          if (typeof window.__cgReconcileModalLoading === 'function') {
            window.__cgReconcileModalLoading(modals[j]);
          }
        }
      }
    } catch (e) {}
  };
  window.__cgScanLightboxZoom(document.body || document.documentElement);

  // Block multi-finger pinch zoom everywhere outside an active zoomable lightbox photo
  document.addEventListener('touchmove', function(e) {
    try {
      if (e.touches && e.touches.length > 1 && !isZoomableLightboxImage(e.target)) {
        e.preventDefault();
      }
    } catch (err) {}
  }, { capture: true, passive: false });

  document.addEventListener('gesturestart', function(e) {
    try {
      if (!isZoomableLightboxImage(e.target)) {
        e.preventDefault();
      }
    } catch (err) {}
  }, { capture: true, passive: false });

  // Native Android back handler for WebView modals and mobile sidebar drawer
  window.__cgHandleBackPress = function() {
    try {
      var unifiedLb = document.getElementById('cg-fullscreen-media-lightbox');
      if (unifiedLb) {
        var confirmBox = unifiedLb.querySelector('.cg-lb-confirm-backdrop');
        if (confirmBox && confirmBox.parentNode) {
          confirmBox.parentNode.removeChild(confirmBox);
          return true;
        }
        if (typeof window.__cgCloseUnifiedLightbox === 'function') {
          window.__cgCloseUnifiedLightbox();
          return true;
        }
      }

      var overlays = document.querySelectorAll('.fixed.inset-0, [role="dialog"]');
      for (var i = overlays.length - 1; i >= 0; i--) {
        var ov = overlays[i];
        if (!ov) continue;
        var cs = window.getComputedStyle(ov);
        if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') continue;
        var rect = ov.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) continue;

        var closeBtn = ov.querySelector(
          'button[aria-label="Close preview"], button[aria-label="Close"], button[title="Close preview"], button[title="Close"]'
        );
        if (closeBtn) {
          closeBtn.click();
          return true;
        }
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
        return true;
      }

      if (window.innerWidth < 768) {
        var aside = document.querySelector('aside');
        if (aside && aside.classList && aside.classList.contains('translate-x-0') &&
            !aside.classList.contains('-translate-x-full')) {
          var menuBtn = document.querySelector('button[aria-label="Toggle navigation menu"]');
          if (menuBtn) {
            menuBtn.click();
            return true;
          }
          var mainEl = document.querySelector('main');
          if (mainEl) {
            mainEl.click();
            return true;
          }
        }
      }
    } catch (e) {}
    return false;
  };

  // --- 0b. 120Hz Compositor Transitions & Mobile Sidebar Drag-to-Dismiss ---
  function runCompositorEnter(el, initialTransform, initialOpacity, durationMs, easing) {
    if (!el || !el.style || el.__cgEnterAnimated) return;
    el.__cgEnterAnimated = true;
    el.style.willChange = 'transform, opacity';
    el.style.transition = 'none';
    el.style.opacity = String(initialOpacity);
    el.style.transform = initialTransform;
    void el.offsetWidth;
    requestAnimationFrame(function() {
      if (!el.isConnected) return;
      el.style.transition = 'transform ' + durationMs + 'ms ' + easing + ', opacity ' + durationMs + 'ms ease';
      el.style.opacity = '1';
      el.style.transform = 'translate3d(0, 0, 0) scale(1)';
      setTimeout(function() {
        if (!el.isConnected) return;
        el.style.transition = '';
        el.style.transform = '';
        el.style.opacity = '';
        el.style.willChange = '';
      }, durationMs + 25);
    });
  }

  function animateModalOverlayMount(ov) {
    if (!ov || !ov.style || ov.__cgModalAnimated) return;
    var cls = String(ov.className || '');
    if (cls.indexOf('bottom-20') !== -1 || ov.id === 'cg-mobile-sidebar-backdrop' || ov.id === 'cg-fullscreen-media-lightbox') return;
    ov.__cgModalAnimated = true;

    if (typeof window.__cgTryReplaceReactMediaModal === 'function' && window.__cgTryReplaceReactMediaModal(ov)) {
      return;
    }

    if (typeof window.__cgAttachViewModalSwipe === 'function') {
      window.__cgAttachViewModalSwipe(ov);
    }
    if (typeof window.__cgAttachPhotosLightboxSwipe === 'function') {
      window.__cgAttachPhotosLightboxSwipe(ov);
    }
    if (typeof window.__cgReconcileModalLoading === 'function') {
      window.__cgReconcileModalLoading(ov);
      setTimeout(function() {
        if (ov.isConnected) window.__cgReconcileModalLoading(ov);
      }, 150);
    }

    var pendingSwipe = window.__cgPendingSwipeTransition;
    var isSwipeNav = Boolean(pendingSwipe && (Date.now() - pendingSwipe.at) < 1500 && ov.querySelector(':scope > div.w-full.max-w-4xl'));

    if (!isSwipeNav) {
      ov.style.transition = 'none';
      ov.style.opacity = '0';
      void ov.offsetWidth;
      requestAnimationFrame(function() {
        if (!ov.isConnected) return;
        ov.style.transition = 'opacity 160ms cubic-bezier(0.05, 0.7, 0.1, 1.0)';
        ov.style.opacity = '1';
        setTimeout(function() {
          if (!ov.isConnected) return;
          ov.style.transition = '';
          ov.style.opacity = '';
        }, 185);
      });
    }

    var card = ov.querySelector(':scope > div.rounded-2xl, :scope > div.max-w-4xl, :scope > div.max-w-5xl, :scope > div.max-w-2xl, :scope > div.max-w-xl, :scope > div.max-w-lg, :scope > div.max-w-md, :scope > div.max-w-sm');
    if (isSwipeNav && card) {
      window.__cgPendingSwipeTransition = null;
      if (pendingSwipe.savedScrollY !== undefined) {
        try { window.scrollTo(0, pendingSwipe.savedScrollY); } catch (e) {}
      }
      var mediaBody = card.querySelector(':scope > .flex-1') || card;
      var enterOffset = pendingSwipe.dir === 'left' ? 'translate3d(28px, 0, 0)' : 'translate3d(-28px, 0, 0)';
      mediaBody.__cgEnterAnimated = false;
      runCompositorEnter(mediaBody, enterOffset, 0, 160, 'cubic-bezier(0.05, 0.7, 0.1, 1.0)');
      if (pendingSwipe.badgeText && typeof window.__cgShowModalSwipeBadge === 'function') {
        window.__cgShowModalSwipeBadge(card, pendingSwipe.badgeText);
      }
      return;
    }

    if (card && !card.querySelector('img[data-cg-zoomed]')) {
      runCompositorEnter(card, 'translate3d(0, 10px, 0) scale(0.96)', 0, 180, 'cubic-bezier(0.05, 0.7, 0.1, 1.0)');
    }
  }

  // --- 0c. Reconcile Stuck Cached Photo Loaders & My Files / Shared Neighboring Media Swipe ---
  var VIEW_MEDIA_EXT_RE = /\.(jpe?g|png|webp|gif|bmp|avif|tiff?|heic|heif|mp4|mov|webm|mkv|avi|m4v|3gp)$/i;

  function isModalPreviewImageCandidate(el) {
    if (!el || el.tagName !== 'IMG') return false;
    if (el.getAttribute('aria-hidden') === 'true') return false;
    var cls = String(el.className || '');
    if (cls.indexOf('blur') !== -1 || cls.indexOf('pointer-events-none') !== -1) return false;
    if (el.closest && el.closest('.border-b.shrink-0')) return false;
    if (!el.closest || !el.closest('.fixed.inset-0')) return false;
    var src = el.getAttribute('src') || el.src || '';
    if (!src) return false;
    var rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0 && rect.width <= 48 && rect.height <= 48) return false;
    return cls.indexOf('object-contain') !== -1 ||
      cls.indexOf('max-h-[75vh]') !== -1 ||
      cls.indexOf('max-h-[80vh]') !== -1;
  }

  function hideStuckPhotoLoaderOverlays(scopeEl) {
    try {
      if (!scopeEl || typeof scopeEl.querySelectorAll !== 'function') return;
      var overlays = scopeEl.querySelectorAll('div.absolute.inset-0');
      for (var i = 0; i < overlays.length; i++) {
        var ov = overlays[i];
        var text = (ov.textContent || '').trim();
        if (/loading high-resolution photo|loading image/i.test(text)) {
          ov.style.display = 'none';
        }
      }
    } catch (e) {}
  }

  function markPreviewImageReady(img) {
    try {
      if (!img || !img.isConnected) return;
      if (!img.__cgSyntheticLoadSent) {
        img.__cgSyntheticLoadSent = true;
        try {
          img.dispatchEvent(new Event('load', { bubbles: false }));
        } catch (e) {}
      }
      var cls = String(img.className || '');
      if (cls.indexOf('opacity-0') !== -1 && cls.indexOf('absolute') === -1) {
        img.style.opacity = '1';
      }
      var scope = (img.closest && (img.closest('.max-h-\\[75vh\\]') || img.closest('.max-h-\\[80vh\\]') || img.closest('.fixed.inset-0'))) || img.parentElement;
      if (scope) {
        hideStuckPhotoLoaderOverlays(scope);
      }
      if (typeof window.__cgScanLightboxZoom === 'function') {
        window.__cgScanLightboxZoom(img);
      }
    } catch (e) {}
  }

  window.__cgReconcileModalLoading = function(modalRoot) {
    try {
      var target = modalRoot || document;
      if (!target || typeof target.querySelectorAll !== 'function') return;
      var imgs = target.querySelectorAll('img');
      for (var i = 0; i < imgs.length; i++) {
        (function(img) {
          if (!isModalPreviewImageCandidate(img)) return;
          if (!img.__cgLoaderHooked) {
            img.__cgLoaderHooked = true;
            img.addEventListener('load', function() {
              markPreviewImageReady(img);
            });
          }
          if (img.complete && img.naturalWidth > 0) {
            markPreviewImageReady(img);
            return;
          }
          var src = img.getAttribute('src') || img.src || '';
          if ((src.indexOf('blob:') === 0 || src.indexOf('data:') === 0) &&
              typeof img.decode === 'function' &&
              img.__cgDecodingSrc !== src) {
            img.__cgDecodingSrc = src;
            img.decode().then(function() {
              if (img.isConnected && (img.getAttribute('src') === src || img.src === src)) {
                markPreviewImageReady(img);
              }
            }).catch(function() {});
          }
        })(imgs[i]);
      }
    } catch (e) {}
  };

  function collectViewMediaItems() {
    var result = [];
    var seenEls = new Set();
    try {
      var mainEl = document.querySelector('main');
      if (!mainEl) return result;

      var items = mainEl.querySelectorAll(
        'div.grid div.group.relative.rounded-xl, div.flex-col div.group.relative.rounded-xl, tbody tr'
      );
      for (var i = 0; i < items.length; i++) {
        var el = items[i];
        if (!el || seenEls.has(el) || el.closest('.fixed.inset-0')) continue;
        var rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) continue;

        if (el.tagName === 'TR') {
          if (!el.querySelector('td:first-child .rounded')) continue;
        } else if (el.querySelector('svg.lucide-folder')) {
          continue;
        }

        var titleNode =
          el.querySelector('div.min-w-0 span[title]') ||
          el.querySelector('div.min-w-0 p[title]') ||
          el.querySelector('span.font-medium[title]') ||
          el.querySelector('span[title], p[title]');
        var fileName = titleNode ? (titleNode.getAttribute('title') || titleNode.textContent || '').trim() : '';
        if (!fileName || !VIEW_MEDIA_EXT_RE.test(fileName)) continue;

        var clickTarget = el;
        if (el.tagName !== 'TR' && el.className && String(el.className).indexOf('flex-row') !== -1) {
          clickTarget = el.querySelector('div.cursor-pointer') || el;
        } else if (el.tagName !== 'TR' && !el.closest('div.grid')) {
          clickTarget = el.querySelector('div.cursor-pointer') || el;
        }

        seenEls.add(el);
        result.push({ name: fileName, el: clickTarget });
      }
    } catch (e) {}
    return result;
  }

  function findMatchingMediaIndex(list, currentName) {
    if (!currentName || !list || list.length === 0) return -1;
    var exactTarget = currentName.trim();
    for (var i = 0; i < list.length; i++) {
      if (list[i].name === exactTarget) return i;
    }
    var lowerTarget = exactTarget.toLowerCase();
    for (var j = 0; j < list.length; j++) {
      if (list[j].name.toLowerCase() === lowerTarget) return j;
    }
    return -1;
  }

  window.__cgShowModalSwipeBadge = function(card, text) {
    try {
      if (!card || !text) return;
      var mediaBody = card.querySelector(':scope > .flex-1') || card;
      var oldBadge = mediaBody.querySelector('#cg-modal-swipe-badge');
      if (oldBadge && oldBadge.parentNode) {
        oldBadge.parentNode.removeChild(oldBadge);
      }
      var badge = document.createElement('div');
      badge.id = 'cg-modal-swipe-badge';
      badge.textContent = text;
      badge.style.cssText = [
        'position: absolute',
        'bottom: 12px',
        'left: 50%',
        'transform: translate3d(-50%, 4px, 0)',
        'z-index: 40',
        'padding: 4px 10px',
        'border-radius: 9999px',
        'background: rgba(15, 23, 42, 0.78)',
        'color: #f8fafc',
        'font-size: 11px',
        'font-weight: 600',
        'letter-spacing: 0.02em',
        'border: 1px solid rgba(255, 255, 255, 0.14)',
        'pointer-events: none',
        'opacity: 0',
        'transition: opacity 150ms ease, transform 150ms ease'
      ].join(';');
      mediaBody.appendChild(badge);
      requestAnimationFrame(function() {
        badge.style.opacity = '1';
        badge.style.transform = 'translate3d(-50%, 0, 0)';
      });
      setTimeout(function() {
        if (!badge.isConnected) return;
        badge.style.opacity = '0';
        badge.style.transform = 'translate3d(-50%, 4px, 0)';
        setTimeout(function() {
          if (badge.parentNode) badge.parentNode.removeChild(badge);
        }, 180);
      }, 1200);
    } catch (e) {}
  };

  window.__cgAttachViewModalSwipe = function(ov) {
    try {
      if (!ov || ov.__cgViewSwipeAttached) return;
      var card = ov.querySelector(':scope > div.w-full.max-w-4xl');
      if (!card) return;
      var header = card.querySelector(':scope > .border-b.shrink-0');
      var titleSpan = header && header.querySelector('span[title], span.truncate');
      var mediaBody = card.querySelector(':scope > .flex-1') || card;
      if (!header || !titleSpan || !mediaBody) return;

      ov.__cgViewSwipeAttached = true;

      function getCurrentHeaderName() {
        return (titleSpan.getAttribute('title') || titleSpan.textContent || '').trim();
      }

      function hasZoomedModalImage() {
        var imgs = card.querySelectorAll('img');
        for (var i = 0; i < imgs.length; i++) {
          var z = imgs[i].__cgZoom;
          if (z && (z.scale > 1.02 || z.wasMultiTouch)) return true;
        }
        return false;
      }

      var swipe = {
        active: false,
        blocked: false,
        moved: false,
        startX: 0,
        startY: 0,
        lastX: 0,
        lastY: 0
      };

      mediaBody.addEventListener('touchstart', function(e) {
        if (!e.touches || e.touches.length !== 1 || hasZoomedModalImage()) {
          swipe.active = false;
          swipe.blocked = true;
          return;
        }
        var tgt = e.target;
        if (tgt && tgt.closest && tgt.closest('button, a, input, textarea, [role="button"], .overflow-y-auto')) {
          swipe.active = false;
          swipe.blocked = true;
          return;
        }
        swipe.active = true;
        swipe.blocked = false;
        swipe.moved = false;
        swipe.startX = e.touches[0].clientX;
        swipe.startY = e.touches[0].clientY;
        swipe.lastX = swipe.startX;
        swipe.lastY = swipe.startY;
      }, { passive: true });

      mediaBody.addEventListener('touchmove', function(e) {
        if (!swipe.active || swipe.blocked) return;
        if (!e.touches || e.touches.length !== 1 || hasZoomedModalImage()) {
          swipe.blocked = true;
          return;
        }
        swipe.lastX = e.touches[0].clientX;
        swipe.lastY = e.touches[0].clientY;
        swipe.moved = true;
      }, { passive: true });

      mediaBody.addEventListener('touchend', function() {
        if (!swipe.active || swipe.blocked || !swipe.moved) {
          swipe.active = false;
          return;
        }
        swipe.active = false;
        if (hasZoomedModalImage()) return;

        var dx = swipe.lastX - swipe.startX;
        var dy = swipe.lastY - swipe.startY;
        if (Math.abs(dx) <= 55 || Math.abs(dx) <= Math.abs(dy) * 1.3) return;

        var currentName = getCurrentHeaderName();
        if (!VIEW_MEDIA_EXT_RE.test(currentName)) return;

        var mediaList = collectViewMediaItems();
        var currentIndex = findMatchingMediaIndex(mediaList, currentName);
        if (mediaList.length === 0 || currentIndex === -1) return;

        var targetIndex = dx < 0 ? currentIndex + 1 : currentIndex - 1;
        if (targetIndex < 0 || targetIndex >= mediaList.length) {
          window.__cgShowModalSwipeBadge(card, (currentIndex + 1) + ' / ' + mediaList.length);
          return;
        }

        var targetEntry = mediaList[targetIndex];
        if (!targetEntry || !targetEntry.el || !targetEntry.el.isConnected) return;

        var savedScrollY = window.scrollY;
        window.__cgPendingSwipeTransition = {
          dir: dx < 0 ? 'left' : 'right',
          badgeText: (targetIndex + 1) + ' / ' + mediaList.length,
          savedScrollY: savedScrollY,
          at: Date.now()
        };

        mediaBody.style.transition = 'transform 140ms cubic-bezier(0.3, 0.0, 0.8, 0.15), opacity 140ms ease';
        mediaBody.style.transform = 'translate3d(' + (dx < 0 ? '-28px' : '28px') + ', 0, 0)';
        mediaBody.style.opacity = '0';

        setTimeout(function() {
          var closeBtn = header.querySelector('button[aria-label="Close"], button[title="Close"]');
          if (closeBtn) {
            closeBtn.click();
          } else {
            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
          }
          requestAnimationFrame(function() {
            setTimeout(function() {
              try {
                if (Math.abs(window.scrollY - savedScrollY) > 2) {
                  window.scrollTo(0, savedScrollY);
                }
                if (targetEntry.el && targetEntry.el.isConnected) {
                  targetEntry.el.click();
                }
              } catch (err) {}
            }, 16);
          });
        }, 135);
      }, { passive: true });
    } catch (e) {}
  };

  window.__cgAttachGooglePhotosSwipe = function(cfg) {
    try {
      if (!cfg || !cfg.gestureRoot || cfg.gestureRoot.__cgGooglePhotosSwipeAttached) return;
      cfg.gestureRoot.__cgGooglePhotosSwipeAttached = true;

      var isPinching = false;
      var isCarouselAnimating = false;
      var dragActive = false;
      var dragDecided = false;
      var startX = 0;
      var startY = 0;
      var startAt = 0;
      var lastDx = 0;
      var lastVw = 360;

      cfg.gestureRoot.addEventListener('touchstart', function(e) {
        if (cfg.onTouchStartRaw) cfg.onTouchStartRaw(e);
        if (e.touches && e.touches.length > 1) {
          isPinching = true;
          dragActive = false;
          dragDecided = false;
          return;
        }
        if (isPinching || cfg.isZoomed() || isCarouselAnimating || (cfg.isBusy && cfg.isBusy()) || !e.touches || e.touches.length !== 1) {
          dragActive = false;
          dragDecided = false;
          return;
        }
        if (cfg.canStart && !cfg.canStart(e)) {
          dragActive = false;
          dragDecided = false;
          return;
        }
        dragActive = true;
        dragDecided = false;
        startX = e.touches[0].clientX;
        startY = e.touches[0].clientY;
        startAt = Date.now();
        lastDx = 0;
        lastVw = window.innerWidth || 360;
        if (cfg.onDragPrepare) cfg.onDragPrepare();
      }, { passive: false });

      cfg.gestureRoot.addEventListener('touchmove', function(e) {
        if (cfg.onTouchMoveRaw) {
          if (cfg.onTouchMoveRaw(e) === false) return;
        }
        if (e.touches && e.touches.length > 1) {
          isPinching = true;
        }
        if (isPinching || cfg.isZoomed() || isCarouselAnimating || (cfg.isBusy && cfg.isBusy()) || !dragActive || !e.touches || e.touches.length !== 1) {
          if (dragActive && dragDecided && cfg.onCancelDrag) {
            cfg.onCancelDrag();
          }
          dragActive = false;
          dragDecided = false;
          return;
        }

        var rawDx = e.touches[0].clientX - startX;
        var rawDy = e.touches[0].clientY - startY;
        if (!dragDecided) {
          if (Math.abs(rawDx) > 10 && Math.abs(rawDx) > Math.abs(rawDy) * 1.35) {
            dragDecided = true;
          } else if (Math.abs(rawDy) > 10 && Math.abs(rawDy) >= Math.abs(rawDx)) {
            dragActive = false;
            return;
          } else {
            return;
          }
        }

        var effDx = rawDx;
        if ((rawDx > 0 && !cfg.hasPrev()) || (rawDx < 0 && !cfg.hasNext())) {
          effDx = rawDx * 0.25;
        }
        lastDx = effDx;
        e.preventDefault();
        cfg.onDragMove(effDx, lastVw);
      }, { passive: false });

      function finishSharedSwipe(e, cancelled) {
        var rem = (e && e.touches) ? e.touches.length : 0;
        if (rem > 0) {
          dragActive = false;
          dragDecided = false;
          return;
        }
        var hadPinch = isPinching;
        isPinching = false;

        if (cfg.onTouchEndRaw) {
          if (cfg.onTouchEndRaw(e, dragDecided) === false) {
            dragActive = false;
            dragDecided = false;
            lastDx = 0;
            return;
          }
        }

        var wasActive = dragActive;
        var wasDecided = dragDecided;
        var dx = lastDx;
        var dt = Math.max(1, Date.now() - startAt);
        var vx = dx / dt;
        var vw = lastVw || window.innerWidth || 360;
        dragActive = false;
        dragDecided = false;
        lastDx = 0;

        if (!wasActive || !wasDecided) return;

        var meetsThreshold = Math.abs(dx) > vw * 0.22 || (Math.abs(vx) > 0.32 && Math.abs(dx) > 28);
        var canCommit = !cancelled && !hadPinch && !cfg.isZoomed() && !isCarouselAnimating &&
          !(cfg.isBusy && cfg.isBusy()) && meetsThreshold;
        var goNext = canCommit && dx < 0 && cfg.hasNext();
        var goPrev = canCommit && dx > 0 && cfg.hasPrev();

        if (goNext || goPrev) {
          isCarouselAnimating = true;
          if (cfg.setAnimating) cfg.setAnimating(true);
          var dir = goNext ? 1 : -1;
          var gapPx = cfg.slideGapPx !== undefined ? cfg.slideGapPx : 16;
          var targetX = goNext ? -(vw + gapPx) : (vw + gapPx);
          var committed = false;
          var commitTimer;
          var watchEl = cfg.transitionTargetEl;

          function onCommitEnd(ev) {
            if (ev && ev.target !== watchEl) return;
            if (ev && ev.propertyName && ev.propertyName !== 'transform') return;
            if (committed) return;
            committed = true;
            watchEl.removeEventListener('transitionend', onCommitEnd);
            clearTimeout(commitTimer);
            cfg.onCommitSlide(dir, vw, function() {
              isCarouselAnimating = false;
              if (cfg.setAnimating) cfg.setAnimating(false);
            });
          }

          watchEl.addEventListener('transitionend', onCommitEnd);
          commitTimer = setTimeout(onCommitEnd, 225);
          cfg.onAnimateTo(targetX, 210, 'cubic-bezier(0.22, 1, 0.36, 1)', dir, vw);
          return;
        }

        if (Math.abs(dx) > 0.5) {
          isCarouselAnimating = true;
          if (cfg.setAnimating) cfg.setAnimating(true);
          var snapped = false;
          var snapTimer;
          var snapEl = cfg.transitionTargetEl;

          function onSnapEnd(ev) {
            if (ev && ev.target !== snapEl) return;
            if (ev && ev.propertyName && ev.propertyName !== 'transform') return;
            if (snapped) return;
            snapped = true;
            snapEl.removeEventListener('transitionend', onSnapEnd);
            clearTimeout(snapTimer);
            cfg.onSnapBackEnd();
            isCarouselAnimating = false;
            if (cfg.setAnimating) cfg.setAnimating(false);
          }

          snapEl.addEventListener('transitionend', onSnapEnd);
          snapTimer = setTimeout(onSnapEnd, 195);
          cfg.onAnimateTo(0, 180, 'cubic-bezier(0.2, 0, 0, 1)', 0, vw);
        } else {
          cfg.onSnapBackEnd();
        }
      }

      cfg.gestureRoot.addEventListener('touchend', function(e) { finishSharedSwipe(e, false); }, { passive: true });
      cfg.gestureRoot.addEventListener('touchcancel', function(e) { finishSharedSwipe(e, true); }, { passive: true });
    } catch (e) {}
  };

  window.__cgAttachPhotosLightboxSwipe = function(ov) {
    try {
      if (!ov || ov.__cgPhotosSwipeAttached) return;
      var mediaWrap = ov.querySelector(':scope > div.max-w-5xl');
      if (!mediaWrap) return;
      ov.__cgPhotosSwipeAttached = true;

      var isPhotosCarouselAnimating = false;
      var isPhotosChromeHidden = false;
      var photosSingleTapTimer = null;
      var tapStartX = 0;
      var tapStartY = 0;
      var tapStartAt = 0;
      var tapMaxMove = 0;
      var tapEligible = false;
      var suppressSingleTap = false;
      var lastTapUpAt = 0;
      var lastTapUpX = 0;
      var lastTapUpY = 0;
      var suppressBackdropCloseUntil = 0;

      var peekPrev = document.createElement('div');
      peekPrev.className = 'cg-photos-peek-slide';
      var peekNext = document.createElement('div');
      peekNext.className = 'cg-photos-peek-slide';
      ov.appendChild(peekPrev);
      ov.appendChild(peekNext);

      function resetPeekSlides(vw) {
        var offset = (vw || window.innerWidth || 360) + 16;
        peekPrev.style.transition = 'none';
        peekPrev.style.visibility = 'hidden';
        peekPrev.style.transform = 'translate3d(' + (-offset) + 'px, 0, 0)';
        peekNext.style.transition = 'none';
        peekNext.style.visibility = 'hidden';
        peekNext.style.transform = 'translate3d(' + offset + 'px, 0, 0)';
      }
      resetPeekSlides();

      function populatePeekPanel(panelEl, listItem) {
        panelEl.innerHTML = '';
        if (!listItem || !listItem.id) return;
        var fId = String(listItem.id);
        var resolved = window.__cgResolvedMediaCache.get(fId);
        var reg = window.__cgFileRegistry.byId.get(fId);
        var src = (resolved && !resolved.isVideo && resolved.fullUrl)
          ? resolved.fullUrl
          : ((reg && reg.thumbnailUrl) || '');
        if (!src) return;
        var pImg = document.createElement('img');
        pImg.alt = listItem.name || '';
        if (src.indexOf('blob:') !== 0 && src.indexOf('data:') !== 0 && src.indexOf('files.cloudguard.site') !== -1) {
          pImg.crossOrigin = 'use-credentials';
        }
        pImg.src = src;
        panelEl.appendChild(pImg);
      }

      function preparePhotosPeekNeighbors() {
        try {
          var titleNode = ov.querySelector('.absolute.top-3 span[title], .absolute.top-3 span.truncate');
          var curName = titleNode ? (titleNode.getAttribute('title') || titleNode.textContent || '').trim() : '';
          var idx = (curName && trackedMediaItems.length) ? findMatchingMediaIndex(trackedMediaItems, curName) : -1;
          populatePeekPanel(peekPrev, idx > 0 ? trackedMediaItems[idx - 1] : null);
          populatePeekPanel(peekNext, (idx !== -1 && idx + 1 < trackedMediaItems.length) ? trackedMediaItems[idx + 1] : null);
        } catch (e) {}
      }

      function setPhotosChromeHidden(hidden) {
        isPhotosChromeHidden = Boolean(hidden);
        if (photosSingleTapTimer) {
          clearTimeout(photosSingleTapTimer);
          photosSingleTapTimer = null;
        }
        if (!ov || !ov.isConnected) return;
        if (isPhotosChromeHidden) ov.classList.add('cg-photos-immersive');
        else ov.classList.remove('cg-photos-immersive');
      }

      function isZoomed() {
        var imgs = ov.querySelectorAll('img');
        for (var i = 0; i < imgs.length; i++) {
          var z = imgs[i].__cgZoom;
          if (z && (z.scale > 1.02 || z.mode === 'pinch' || z.wasMultiTouch)) return true;
        }
        return false;
      }

      function resetAllZoomInOverlay() {
        var imgs = ov.querySelectorAll('img');
        for (var i = 0; i < imgs.length; i++) {
          if (imgs[i].__cgZoom) resetImgZoom(imgs[i], false);
        }
      }

      function swapCachedPhotosImgIfAvailable() {
        try {
          var imgs = mediaWrap.querySelectorAll('img');
          for (var i = 0; i < imgs.length; i++) {
            (function(curImg) {
              curImg.style.opacity = '1';
              curImg.style.visibility = 'visible';
              curImg.style.clip = 'auto';
              curImg.style.clipPath = 'none';
              curImg.style.contentVisibility = 'visible';
              var s = curImg.getAttribute('src') || curImg.src || '';
              if (!s || s.indexOf('blob:') === 0 || s.indexOf('data:') === 0) return;
              var fId = signedUrlToFileIdMap.get(s);
              if (!fId) return;
              var keyId = String(fId);
              var entry = window.__cgResolvedMediaCache.get(keyId);
              if (entry && !entry.isVideo && entry.fullUrl && entry.fullUrl.indexOf('blob:') === 0) {
                if (curImg.getAttribute('src') !== entry.fullUrl) {
                  curImg.removeAttribute('crossorigin');
                  curImg.src = entry.fullUrl;
                }
                return;
              }
              if (typeof window.__cgGetDiskCachedImageBlobUrl === 'function') {
                window.__cgGetDiskCachedImageBlobUrl(keyId).then(function(diskUrl) {
                  if (!diskUrl || !curImg.isConnected) return;
                  var nowSrc = curImg.getAttribute('src') || curImg.src || '';
                  if (nowSrc === s) {
                    curImg.removeAttribute('crossorigin');
                    curImg.src = diskUrl;
                  }
                }).catch(function() {});
              }
            })(imgs[i]);
          }
        } catch (e) {}
      }
      swapCachedPhotosImgIfAvailable();

      // Single-tap immersive chrome toggle (yields cleanly after 230ms to double-tap zoom)
      ov.addEventListener('touchstart', function(e) {
        if (photosSingleTapTimer) {
          clearTimeout(photosSingleTapTimer);
          photosSingleTapTimer = null;
          suppressSingleTap = true;
        } else {
          suppressSingleTap = false;
        }
        if (!e.touches || e.touches.length !== 1) {
          tapEligible = false;
          return;
        }
        if (e.target && e.target.closest && e.target.closest('button, a, input, textarea, .absolute.top-3, .absolute.bottom-3, [role="dialog"] .cg-lb-confirm-card')) {
          tapEligible = false;
          return;
        }
        var t0 = e.touches[0];
        var now = Date.now();
        if (lastTapUpAt > 0 && (now - lastTapUpAt) < 280 &&
            Math.hypot(t0.clientX - lastTapUpX, t0.clientY - lastTapUpY) <= 32) {
          suppressSingleTap = true;
        }
        tapStartX = t0.clientX;
        tapStartY = t0.clientY;
        tapStartAt = now;
        tapMaxMove = 0;
        tapEligible = !isZoomed() && !isPhotosCarouselAnimating;
      }, { capture: true, passive: true });

      ov.addEventListener('touchmove', function(e) {
        if (!tapEligible || !e.touches || e.touches.length !== 1) {
          tapEligible = false;
          return;
        }
        var d = Math.hypot(e.touches[0].clientX - tapStartX, e.touches[0].clientY - tapStartY);
        if (d > tapMaxMove) tapMaxMove = d;
        if (d >= 10) tapEligible = false;
      }, { capture: true, passive: true });

      ov.addEventListener('touchend', function(e) {
        if (!tapEligible) return;
        if (e.touches && e.touches.length > 0) {
          tapEligible = false;
          return;
        }
        var dtTap = Date.now() - tapStartAt;
        var tapPoint = (e.changedTouches && e.changedTouches[0]) ? e.changedTouches[0] : null;
        var moveEnd = tapPoint ? Math.hypot(tapPoint.clientX - tapStartX, tapPoint.clientY - tapStartY) : tapMaxMove;
        tapEligible = false;

        if (suppressSingleTap || isZoomed() || isPhotosCarouselAnimating) {
          suppressSingleTap = false;
          return;
        }
        if (dtTap < 240 && Math.max(tapMaxMove, moveEnd) < 10) {
          suppressBackdropCloseUntil = Date.now() + 450;
          var endNow = Date.now();
          lastTapUpAt = endNow;
          if (tapPoint) {
            lastTapUpX = tapPoint.clientX;
            lastTapUpY = tapPoint.clientY;
          }
          if (photosSingleTapTimer) clearTimeout(photosSingleTapTimer);
          photosSingleTapTimer = setTimeout(function() {
            photosSingleTapTimer = null;
            if (!ov || !ov.isConnected || isZoomed() || isPhotosCarouselAnimating) return;
            setPhotosChromeHidden(!isPhotosChromeHidden);
          }, 230);
        }
      }, { capture: true, passive: true });

      ov.addEventListener('touchcancel', function() {
        tapEligible = false;
      }, { capture: true, passive: true });

      // Keep single-tap chrome toggle on empty canvas from closing Photos lightbox
      ov.addEventListener('click', function(e) {
        if (e.target === ov && (Date.now() < suppressBackdropCloseUntil || isPhotosChromeHidden)) {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        var navBtn = e.target && e.target.closest && e.target.closest('button[aria-label="Previous item"], button[aria-label="Next item"], button[aria-label="Close preview"]');
        if (navBtn) {
          setPhotosChromeHidden(false);
        }
      }, true);

      window.__cgAttachGooglePhotosSwipe({
        gestureRoot: ov,
        transitionTargetEl: mediaWrap,
        isZoomed: isZoomed,
        isBusy: function() { return !ov.isConnected; },
        setAnimating: function(v) { isPhotosCarouselAnimating = v; },
        canStart: function(e) {
          return !(e.target && e.target.closest && e.target.closest('button, a, input, textarea, [role="dialog"] .cg-lb-confirm-card'));
        },
        onTouchStartRaw: function(e) {
          if (e.target && e.target.closest && e.target.closest('button, a, input, textarea, [role="dialog"] .cg-lb-confirm-card')) return;
          e.stopPropagation();
        },
        onTouchMoveRaw: function(e) {
          if (e.target && e.target.closest && e.target.closest('button')) return false;
          e.stopPropagation();
          return true;
        },
        onTouchEndRaw: function(e, wasDecided) {
          if (e && e.target && e.target.closest && e.target.closest('button') && !wasDecided) return false;
          if (e) e.stopPropagation();
          return true;
        },
        hasPrev: function() { return Boolean(ov.querySelector('button[aria-label="Previous item"]')); },
        hasNext: function() { return Boolean(ov.querySelector('button[aria-label="Next item"]')); },
        onDragPrepare: preparePhotosPeekNeighbors,
        onDragMove: function(dx, vw) {
          var stepPx = (vw || window.innerWidth || 360) + 16;
          mediaWrap.style.transition = 'none';
          mediaWrap.style.transform = 'translate3d(' + dx.toFixed(1) + 'px, 0, 0)';
          if (peekPrev.firstChild) {
            peekPrev.style.transition = 'none';
            peekPrev.style.visibility = 'visible';
            peekPrev.style.transform = 'translate3d(' + (-stepPx + dx).toFixed(1) + 'px, 0, 0)';
          }
          if (peekNext.firstChild) {
            peekNext.style.transition = 'none';
            peekNext.style.visibility = 'visible';
            peekNext.style.transform = 'translate3d(' + (stepPx + dx).toFixed(1) + 'px, 0, 0)';
          }
        },
        onCancelDrag: function() {
          mediaWrap.style.transition = 'none';
          mediaWrap.style.transform = 'translate3d(0px, 0px, 0px)';
          void mediaWrap.offsetWidth;
          resetPeekSlides();
        },
        onAnimateTo: function(targetX, durationMs, easing, dir, vw) {
          var stepPx = (vw || window.innerWidth || 360) + 16;
          var transCss = 'transform ' + durationMs + 'ms ' + easing;
          mediaWrap.style.transition = transCss;
          mediaWrap.style.transform = 'translate3d(' + targetX + 'px, 0, 0)';
          if (peekPrev.firstChild && peekPrev.style.visibility === 'visible') {
            peekPrev.style.transition = transCss;
            peekPrev.style.transform = 'translate3d(' + (targetX - stepPx) + 'px, 0, 0)';
          }
          if (peekNext.firstChild && peekNext.style.visibility === 'visible') {
            peekNext.style.transition = transCss;
            peekNext.style.transform = 'translate3d(' + (targetX + stepPx) + 'px, 0, 0)';
          }
        },
        onCommitSlide: function(dir, vw, unlock) {
          if (!ov.isConnected) {
            unlock();
            return;
          }
          var prevBtn = ov.querySelector('button[aria-label="Previous item"]');
          var nextBtn = ov.querySelector('button[aria-label="Next item"]');
          var btn = dir === 1 ? nextBtn : prevBtn;
          var landedPeek = dir === 1 ? peekNext : peekPrev;
          var hasLandedVisual = Boolean(landedPeek.firstChild);

          mediaWrap.style.transition = 'none';
          resetAllZoomInOverlay();
          setPhotosChromeHidden(false);
          if (hasLandedVisual) {
            landedPeek.style.transition = 'none';
            landedPeek.style.transform = 'translate3d(0px, 0px, 0px)';
          }
          mediaWrap.style.opacity = '1';
          mediaWrap.style.visibility = 'visible';
          mediaWrap.style.clip = 'auto';
          mediaWrap.style.clipPath = 'none';
          mediaWrap.style.transform = 'translate3d(0px, 0px, 0px)';
          void mediaWrap.offsetWidth;

          if (btn && btn.isConnected) btn.click();
          requestAnimationFrame(function() {
            if (ov.isConnected) swapCachedPhotosImgIfAvailable();
            resetPeekSlides(vw);
            unlock();
            requestAnimationFrame(function() {
              if (ov.isConnected) swapCachedPhotosImgIfAvailable();
            });
          });
        },
        onSnapBackEnd: function() {
          mediaWrap.style.transition = 'none';
          mediaWrap.style.transform = 'translate3d(0px, 0px, 0px)';
          void mediaWrap.offsetWidth;
          resetPeekSlides();
        }
      });
    } catch (e) {}
  };

  function isDropdownOrTrayElement(el) {
    if (!el || el.nodeType !== 1) return false;
    var cls = String(el.className || '');
    if (!cls) return false;
    // Header Upload/Download trays
    if (cls.indexOf('top-16') !== -1 && cls.indexOf('rounded-2xl') !== -1 &&
        (cls.indexOf('shadow-2xl') !== -1 || cls.indexOf('shadow-xl') !== -1)) {
      return true;
    }
    // Floating 3-dot / action dropdown menus inside cards/rows/headers (skip grid cards themselves)
    if (cls.indexOf('absolute') !== -1 &&
        cls.indexOf('rounded-xl') !== -1 &&
        (cls.indexOf('shadow-xl') !== -1 || cls.indexOf('shadow-2xl') !== -1) &&
        cls.indexOf('group') === -1) {
      return true;
    }
    return false;
  }

  window.__cgAnimateAddedSubtree = function(node) {
    try {
      if (!node || node.nodeType !== 1) return;
      if (node.id === 'cg-mobile-sidebar-backdrop' || node.getAttribute('data-cg-clone') === '1') return;

      if ((node.matches && (node.matches('.fixed.inset-0') || node.matches('[role="dialog"]')))) {
        animateModalOverlayMount(node);
      } else if (isDropdownOrTrayElement(node)) {
        runCompositorEnter(node, 'translate3d(0, -6px, 0) scale(0.98)', 0, 160, 'cubic-bezier(0.05, 0.7, 0.1, 1.0)');
      }

      if (typeof node.querySelectorAll === 'function') {
        var modals = node.querySelectorAll('.fixed.inset-0, [role="dialog"]');
        for (var i = 0; i < modals.length; i++) {
          animateModalOverlayMount(modals[i]);
        }
        var trays = node.querySelectorAll('.top-16.rounded-2xl, .absolute.rounded-xl.shadow-xl, .absolute.rounded-xl.shadow-2xl');
        for (var j = 0; j < trays.length; j++) {
          if (isDropdownOrTrayElement(trays[j])) {
            runCompositorEnter(trays[j], 'translate3d(0, -6px, 0) scale(0.98)', 0, 160, 'cubic-bezier(0.05, 0.7, 0.1, 1.0)');
          }
        }
      }
    } catch (e) {}
  };

  function getOrCreateSidebarBackdrop(aside) {
    var bd = document.getElementById('cg-mobile-sidebar-backdrop');
    if (!bd && document.body) {
      bd = document.createElement('div');
      bd.id = 'cg-mobile-sidebar-backdrop';
      bd.addEventListener('click', function(e) {
        e.stopPropagation();
        closeMobileSidebarGracefully();
      });
      if (aside && aside.parentNode) {
        aside.parentNode.insertBefore(bd, aside);
      } else {
        document.body.appendChild(bd);
      }
    }
    return bd;
  }

  function closeMobileSidebarGracefully() {
    if (window.innerWidth >= 768) return false;
    var aside = document.querySelector('aside.fixed.left-0.top-0');
    if (!aside || !aside.classList.contains('translate-x-0')) return false;
    var menuBtn = document.querySelector('button[aria-label="Toggle navigation menu"]');
    if (menuBtn) {
      menuBtn.click();
      return true;
    }
    var mainEl = document.querySelector('main');
    if (mainEl) {
      mainEl.click();
      return true;
    }
    return false;
  }

  function syncSidebarBackdropState(aside) {
    try {
      if (!aside) return;
      var bd = getOrCreateSidebarBackdrop(aside);
      if (!bd) return;
      var isOpenMobile =
        window.innerWidth < 768 &&
        aside.classList.contains('translate-x-0') &&
        !aside.classList.contains('-translate-x-full');
      if (isOpenMobile) {
        bd.classList.add('cg-open');
      } else {
        bd.classList.remove('cg-open');
      }
    } catch (e) {}
  }

  function attachMobileSidebarHandlers(aside) {
    if (!aside || aside.__cgSidebarHooked) return;
    aside.__cgSidebarHooked = true;

    syncSidebarBackdropState(aside);

    if (window.MutationObserver) {
      var asideObs = new MutationObserver(function() {
        syncSidebarBackdropState(aside);
      });
      asideObs.observe(aside, { attributes: true, attributeFilter: ['class'] });
    }

    var drag = {
      active: false,
      decided: false,
      startX: 0,
      startY: 0,
      startAt: 0,
      lastDx: 0
    };

    aside.addEventListener('touchstart', function(e) {
      if (window.innerWidth >= 768 || !aside.classList.contains('translate-x-0')) return;
      if (!e.touches || e.touches.length !== 1) return;
      drag.active = true;
      drag.decided = false;
      drag.startX = e.touches[0].clientX;
      drag.startY = e.touches[0].clientY;
      drag.startAt = Date.now();
      drag.lastDx = 0;
    }, { passive: true });

    aside.addEventListener('touchmove', function(e) {
      if (!drag.active || !e.touches || e.touches.length !== 1) return;
      var dx = e.touches[0].clientX - drag.startX;
      var dy = e.touches[0].clientY - drag.startY;
      if (!drag.decided) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        if (Math.abs(dy) > Math.abs(dx) || dx >= 0) {
          drag.active = false;
          return;
        }
        drag.decided = true;
        aside.classList.add('cg-dragging');
      }
      if (dx > 0) dx = 0;
      drag.lastDx = dx;
      e.preventDefault();
      aside.style.transition = 'none';
      aside.style.transform = 'translate3d(' + dx + 'px, 0, 0)';
      var bd = document.getElementById('cg-mobile-sidebar-backdrop');
      if (bd) {
        var w = Math.max(200, aside.offsetWidth || 256);
        bd.style.transition = 'none';
        bd.style.opacity = String(Math.max(0, 1 + dx / w));
      }
    }, { passive: false });

    function finishSidebarDrag() {
      if (!drag.active) return;
      var wasDecided = drag.decided;
      var dx = drag.lastDx;
      var dt = Math.max(1, Date.now() - drag.startAt);
      var velocity = dx / dt;
      drag.active = false;
      drag.decided = false;
      if (!wasDecided) return;

      aside.classList.remove('cg-dragging');
      var bd = document.getElementById('cg-mobile-sidebar-backdrop');

      if (dx < -65 || velocity < -0.45) {
        aside.style.transition = 'transform 180ms cubic-bezier(0.3, 0.0, 0.8, 0.15)';
        aside.style.transform = 'translate3d(-100%, 0, 0)';
        if (bd) {
          bd.style.transition = 'opacity 180ms cubic-bezier(0.3, 0.0, 0.8, 0.15)';
          bd.style.opacity = '0';
        }
        closeMobileSidebarGracefully();
        setTimeout(function() {
          aside.style.transition = '';
          aside.style.transform = '';
          if (bd) {
            bd.style.transition = '';
            bd.style.opacity = '';
          }
        }, 195);
        return;
      }

      aside.style.transition = 'transform 180ms cubic-bezier(0.05, 0.7, 0.1, 1.0)';
      aside.style.transform = 'translate3d(0, 0, 0)';
      if (bd) {
        bd.style.transition = 'opacity 180ms cubic-bezier(0.05, 0.7, 0.1, 1.0)';
        bd.style.opacity = '1';
      }
      setTimeout(function() {
        aside.style.transition = '';
        aside.style.transform = '';
        if (bd) {
          bd.style.transition = '';
          bd.style.opacity = '';
        }
      }, 195);
    }

    aside.addEventListener('touchend', finishSidebarDrag, { passive: true });
    aside.addEventListener('touchcancel', finishSidebarDrag, { passive: true });
  }

  window.__cgEnsureSidebarHook = function(root) {
    try {
      var target = root || document.body;
      if (!target) return;
      if (target.tagName === 'ASIDE' && target.classList && target.classList.contains('fixed')) {
        attachMobileSidebarHandlers(target);
        return;
      }
      if (typeof target.querySelector === 'function') {
        var aside = target.querySelector('aside.fixed.left-0.top-0');
        if (aside) attachMobileSidebarHandlers(aside);
      }
    } catch (e) {}
  };
  window.__cgEnsureSidebarHook(document.body || document.documentElement);

  // Route / Tab Content Settle (160ms on primary view change only, zero per-card lag)
  var lastTabRouteKey = '';
  function getActiveRouteTabKey() {
    try {
      var p = new URLSearchParams(window.location.search || '');
      return window.location.pathname + '|v=' + (p.get('view') || '') + '|t=' + (p.get('tab') || '');
    } catch (e) {
      return window.location.pathname + window.location.search;
    }
  }
  lastTabRouteKey = getActiveRouteTabKey();

  function triggerTabContentSettle() {
    var nextKey = getActiveRouteTabKey();
    if (nextKey === lastTabRouteKey) return;
    lastTabRouteKey = nextKey;
    requestAnimationFrame(function() {
      var mainEl = document.querySelector('main');
      if (!mainEl) return;
      var viewContainer = mainEl.lastElementChild || mainEl;
      if (!viewContainer || viewContainer === mainEl) {
        viewContainer = mainEl;
      }
      viewContainer.__cgEnterAnimated = false;
      runCompositorEnter(viewContainer, 'translate3d(0, 6px, 0)', 0.4, 160, 'cubic-bezier(0.05, 0.7, 0.1, 1.0)');
    });
  }

  if (window.history) {
    ['pushState', 'replaceState'].forEach(function(methodName) {
      var origMethod = window.history[methodName];
      if (typeof origMethod === 'function') {
        window.history[methodName] = function() {
          var ret = origMethod.apply(this, arguments);
          triggerTabContentSettle();
          return ret;
        };
      }
    });
  }
  window.addEventListener('popstate', triggerTabContentSettle);

  // --- 0b. Native Print Bridge ---
  try {
    window.print = function() {
      if (window.CloudGuardPrint) {
        window.CloudGuardPrint.postMessage('print');
      }
    };
  } catch (e) {}

  // --- 1. Native Chunked HEIC Decoder Bridge (Shared by Worker & Unified Lightbox) ---
  var blobStore = new Map();
  var persistentBlobUrls = new Set();
  var heicWorkerBlobCache = new Map();
  var heicBlobUrlCache = new Map();
  var heicBlobUrlInFlight = new Map();
  var heicBufferInFlight = new Map();
  var pendingHeicWorkerRequests = new Map();
  var heicTransferSeq = 0;
  var prefetchedHeicIds = new Set();

  function isHeicBuffer(rawBuffer) {
    try {
      var u8;
      if (rawBuffer instanceof Uint8Array) {
        u8 = rawBuffer;
      } else if (rawBuffer instanceof ArrayBuffer) {
        u8 = new Uint8Array(rawBuffer);
      } else if (ArrayBuffer.isView(rawBuffer)) {
        u8 = new Uint8Array(rawBuffer.buffer, rawBuffer.byteOffset, rawBuffer.byteLength);
      } else {
        return false;
      }
      if (!u8 || u8.byteLength < 12) return false;
      // ISO-BMFF 'ftyp' box signature at bytes 4..7
      if (u8[4] !== 0x66 || u8[5] !== 0x74 || u8[6] !== 0x79 || u8[7] !== 0x70) {
        return false;
      }
      var heicBrands = {
        heic: true, heix: true, hevc: true, hevx: true,
        heim: true, heis: true, mif1: true, msf1: true
      };
      var scanLimit = Math.min(u8.byteLength, 32);
      for (var off = 8; off + 4 <= scanLimit; off += 4) {
        if (off === 12) continue; // skip 4-byte minor_version
        var brand = String.fromCharCode(u8[off], u8[off + 1], u8[off + 2], u8[off + 3]).toLowerCase();
        if (heicBrands[brand]) return true;
      }
    } catch (e) {}
    return false;
  }

  function computeHeicBufferSignature(uint8) {
    var len = uint8.length;
    var h1 = 0x811c9dc5;
    var h2 = 0x9e3779b1;
    var headEnd = Math.min(len, 4096);
    for (var i = 0; i < headEnd; i++) {
      h1 ^= uint8[i];
      h1 = Math.imul(h1, 0x01000193);
    }
    var midStart = Math.max(0, (len >>> 1) - 2048);
    var midEnd = Math.min(len, midStart + 4096);
    for (var j = midStart; j < midEnd; j++) {
      h2 ^= uint8[j];
      h2 = Math.imul(h2, 0x01000193);
    }
    var tailStart = Math.max(0, len - 4096);
    for (var k = tailStart; k < len; k++) {
      h1 ^= uint8[k];
      h1 = Math.imul(h1, 0x01000193);
    }
    var step = Math.max(1, len >>> 12);
    for (var s = 0; s < len; s += step) {
      h2 ^= uint8[s];
      h2 = Math.imul(h2, 0x01000193);
    }
    return 'buf_' + len + '_' + (h1 >>> 0).toString(16) + '_' + (h2 >>> 0).toString(16);
  }

  function uint8ToBase64Chunks(uint8) {
    var chunks = [];
    var CHUNK_BYTES = 307200; // 300 KB raw -> 409,600 chars (~400 KB base64)
    for (var offset = 0; offset < uint8.length; offset += CHUNK_BYTES) {
      var end = Math.min(offset + CHUNK_BYTES, uint8.length);
      var slice = uint8.subarray(offset, end);
      var parts = [];
      for (var i = 0; i < slice.length; i += 32768) {
        var sub = slice.subarray(i, Math.min(i + 32768, slice.length));
        parts.push(String.fromCharCode.apply(null, sub));
      }
      chunks.push(window.btoa(parts.join('')));
    }
    return chunks;
  }

  window.__cgHeicReceiveChunk = function(requestId, offset, totalBytes, b64Chunk) {
    try {
      var entry = pendingHeicWorkerRequests.get(requestId);
      if (!entry || !b64Chunk) return;
      var bin = window.atob(b64Chunk);
      var len = bin.length;
      var bytes = new Uint8Array(len);
      for (var i = 0; i < len; i++) {
        bytes[i] = bin.charCodeAt(i);
      }
      entry.chunks.push(bytes);
      entry.receivedBytes += len;
    } catch (e) {}
  };

  window.__cgHeicFinish = function(requestId, success, errorMessage) {
    try {
      var entry = pendingHeicWorkerRequests.get(requestId);
      if (!entry) return;
      pendingHeicWorkerRequests.delete(requestId);
      if (entry.timer) clearTimeout(entry.timer);

      if (!success || entry.chunks.length === 0) {
        entry.reject(new Error(errorMessage || 'Native HEIC chunk decode failed'));
        return;
      }

      var jpegBlob = new Blob(entry.chunks, { type: 'image/jpeg' });
      if (entry.cacheKey) {
        heicWorkerBlobCache.set(entry.cacheKey, jpegBlob);
        while (heicWorkerBlobCache.size > 60) {
          var oldestWbKey = heicWorkerBlobCache.keys().next().value;
          if (oldestWbKey === undefined) break;
          heicWorkerBlobCache.delete(oldestWbKey);
        }
      }
      entry.resolve(jpegBlob);
    } catch (e) {
      try {
        var fallback = pendingHeicWorkerRequests.get(requestId);
        if (fallback) {
          pendingHeicWorkerRequests.delete(requestId);
          if (fallback.timer) clearTimeout(fallback.timer);
          fallback.reject(e);
        }
      } catch (_) {}
    }
  };

  function normalizeHeicCacheKey(rawKey) {
    if (!rawKey) return '';
    return String(rawKey).trim().replace(/^(?:heic_|img_)+/, '');
  }

  function decodeHeicBufferWithNative(rawBuffer, explicitCacheKey, bypassPassthrough) {
    var uint8;
    if (rawBuffer instanceof Uint8Array) {
      uint8 = rawBuffer;
    } else if (rawBuffer instanceof ArrayBuffer) {
      uint8 = new Uint8Array(rawBuffer);
    } else if (ArrayBuffer.isView(rawBuffer)) {
      uint8 = new Uint8Array(rawBuffer.buffer, rawBuffer.byteOffset, rawBuffer.byteLength);
    } else {
      return Promise.reject(new Error('Unsupported image buffer type'));
    }

    if (!bypassPassthrough && uint8.byteLength >= 4) {
      var isJpeg = uint8[0] === 0xFF && uint8[1] === 0xD8 && uint8[2] === 0xFF;
      var isPng = uint8[0] === 0x89 && uint8[1] === 0x50 && uint8[2] === 0x4E && uint8[3] === 0x47;
      if (isJpeg || isPng) {
        var passMime = isPng ? 'image/png' : 'image/jpeg';
        return Promise.resolve(new Blob([uint8], { type: passMime }));
      }
    }

    var cacheKey = explicitCacheKey ? normalizeHeicCacheKey(explicitCacheKey) : computeHeicBufferSignature(uint8);
    if (!cacheKey) cacheKey = computeHeicBufferSignature(uint8);
    if (heicWorkerBlobCache.has(cacheKey)) {
      return Promise.resolve(heicWorkerBlobCache.get(cacheKey));
    }
    if (heicBufferInFlight.has(cacheKey)) {
      return heicBufferInFlight.get(cacheKey);
    }
    if (!window.CloudGuardHeic) {
      return Promise.reject(new Error('CloudGuardHeic bridge unavailable'));
    }

    var jobPromise = new Promise(function(resolve, reject) {
      var seq = ++heicTransferSeq;
      var reqId = 'hq_' + seq + '_' + Date.now();
      var transferId = 'tr_' + seq + '_' + Date.now();
      var timer = setTimeout(function() {
        if (pendingHeicWorkerRequests.has(reqId)) {
          pendingHeicWorkerRequests.delete(reqId);
          reject(new Error('Native image chunk decode timed out'));
        }
      }, 30000);

      pendingHeicWorkerRequests.set(reqId, {
        resolve: resolve,
        reject: reject,
        timer: timer,
        cacheKey: cacheKey,
        chunks: [],
        receivedBytes: 0
      });

      try {
        var b64Chunks = uint8ToBase64Chunks(uint8);
        for (var c = 0; c < b64Chunks.length; c++) {
          window.CloudGuardHeic.postMessage(JSON.stringify({
            op: 'appendChunk',
            transferId: transferId,
            base64Chunk: b64Chunks[c],
            reset: c === 0
          }));
        }
        window.CloudGuardHeic.postMessage(JSON.stringify({
          op: 'decode',
          requestId: reqId,
          transferId: transferId,
          cacheKey: cacheKey
        }));
      } catch (e) {
        clearTimeout(timer);
        pendingHeicWorkerRequests.delete(reqId);
        reject(e);
      }
    }).then(function(blob) {
      heicBufferInFlight.delete(cacheKey);
      return blob;
    }, function(err) {
      heicBufferInFlight.delete(cacheKey);
      throw err;
    });

    heicBufferInFlight.set(cacheKey, jobPromise);
    return jobPromise;
  }

  window.__cgDecodeImageBufferToJpegBlobUrl = function(arrayBuffer, cacheKey, bypassPassthrough) {
    var uint8;
    if (arrayBuffer instanceof Uint8Array) {
      uint8 = arrayBuffer;
    } else if (arrayBuffer instanceof ArrayBuffer) {
      uint8 = new Uint8Array(arrayBuffer);
    } else if (ArrayBuffer.isView(arrayBuffer)) {
      uint8 = new Uint8Array(arrayBuffer.buffer, arrayBuffer.byteOffset, arrayBuffer.byteLength);
    } else {
      return Promise.reject(new Error('Invalid image buffer'));
    }

    var resolvedKey = cacheKey ? normalizeHeicCacheKey(cacheKey) : computeHeicBufferSignature(uint8);
    if (!resolvedKey) resolvedKey = computeHeicBufferSignature(uint8);
    if (heicBlobUrlCache.has(resolvedKey)) {
      return Promise.resolve(heicBlobUrlCache.get(resolvedKey));
    }
    if (heicBlobUrlInFlight.has(resolvedKey)) {
      return heicBlobUrlInFlight.get(resolvedKey);
    }

    var p = decodeHeicBufferWithNative(uint8, resolvedKey, Boolean(bypassPassthrough)).then(function(jpegBlob) {
      var createObjUrl = typeof origCreateObjectURL === 'function'
        ? origCreateObjectURL
        : window.URL.createObjectURL;
      var blobUrl = createObjUrl(jpegBlob);
      blobStore.set(blobUrl, jpegBlob);
      persistentBlobUrls.add(blobUrl);
      heicBlobUrlCache.set(resolvedKey, blobUrl);
      while (heicBlobUrlCache.size > 60) {
        var oldestHbKey = heicBlobUrlCache.keys().next().value;
        if (oldestHbKey === undefined) break;
        heicBlobUrlCache.delete(oldestHbKey);
      }
      return blobUrl;
    }).then(function(url) {
      heicBlobUrlInFlight.delete(resolvedKey);
      return url;
    }, function(err) {
      heicBlobUrlInFlight.delete(resolvedKey);
      throw err;
    });

    heicBlobUrlInFlight.set(resolvedKey, p);
    return p;
  };

  window.__cgDecodeHeicBufferToJpegBlobUrl = function(arrayBuffer, cacheKey) {
    return window.__cgDecodeImageBufferToJpegBlobUrl(arrayBuffer, cacheKey, true);
  };

  function deliverWorkerResult(workerInstance, payload) {
    var evt = { data: payload };
    if (typeof workerInstance.onmessage === 'function') {
      workerInstance.onmessage(evt);
    } else if (typeof workerInstance.dispatchEvent === 'function' && typeof MessageEvent === 'function') {
      workerInstance.dispatchEvent(new MessageEvent('message', evt));
    }
  }

  if (window.Worker && Worker.prototype && Worker.prototype.postMessage) {
    var origWorkerPost = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function(msg) {
      try {
        if (msg && msg.type !== 'init' && msg.id !== undefined && window.CloudGuardHeic) {
          if (msg.blob instanceof Blob &&
              (msg.blob.type === 'image/jpeg' || msg.blob.type === 'image/png')) {
            var selfDirectWorker = this;
            var directId = msg.id;
            var directBlob = msg.blob;
            var directMime = msg.blob.type;
            setTimeout(function() {
              deliverWorkerResult(selfDirectWorker, {
                id: directId,
                success: true,
                blob: directBlob,
                mimeType: directMime
              });
            }, 0);
            return;
          }

          if (msg.buffer &&
              (msg.buffer instanceof ArrayBuffer || ArrayBuffer.isView(msg.buffer)) &&
              msg.buffer.byteLength >= 4) {
            var selfWorker = this;
            var taskId = msg.id;
            var rawCopy = msg.buffer instanceof ArrayBuffer
              ? new Uint8Array(msg.buffer)
              : new Uint8Array(msg.buffer.buffer, msg.buffer.byteOffset, msg.buffer.byteLength);

            var workerCacheKey = msg.fileId ? String(msg.fileId) : (msg.cacheKey ? String(msg.cacheKey) : undefined);
            decodeHeicBufferWithNative(rawCopy, workerCacheKey).then(function(jpegBlob) {
              deliverWorkerResult(selfWorker, {
                id: taskId,
                success: true,
                blob: jpegBlob,
                mimeType: jpegBlob.type || 'image/jpeg'
              });
            }).catch(function(err) {
              deliverWorkerResult(selfWorker, {
                id: taskId,
                success: false,
                error: (err && err.message) || 'Native HEIC decode failed'
              });
            });
            return;
          }
        }
      } catch (e) {}
      return origWorkerPost.apply(this, arguments);
    };
  }

  if (window.HTMLImageElement && HTMLImageElement.prototype) {
    try {
      var imgSrcDesc = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
      var imgCorsDesc = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'crossOrigin');
      var origImgSetAttr = HTMLImageElement.prototype.setAttribute;

      HTMLImageElement.prototype.setAttribute = function(name, value) {
        if (String(name).toLowerCase() === 'crossorigin') {
          var curSrc = this.getAttribute('src') || this.src || '';
          if (curSrc.indexOf('blob:') === 0 || curSrc.indexOf('data:') === 0) {
            return;
          }
        }
        return origImgSetAttr.apply(this, arguments);
      };

      if (imgCorsDesc && imgCorsDesc.set) {
        Object.defineProperty(HTMLImageElement.prototype, 'crossOrigin', {
          configurable: true,
          get: imgCorsDesc.get,
          set: function(val) {
            var curSrc = this.getAttribute('src') || this.src || '';
            if (curSrc.indexOf('blob:') === 0 || curSrc.indexOf('data:') === 0) {
              this.removeAttribute('crossorigin');
              return;
            }
            imgCorsDesc.set.call(this, val);
          }
        });
      }

      if (imgSrcDesc && imgSrcDesc.set) {
        Object.defineProperty(HTMLImageElement.prototype, 'src', {
          configurable: true,
          get: imgSrcDesc.get,
          set: function(val) {
            if (typeof val === 'string' && (val.indexOf('blob:') === 0 || val.indexOf('data:') === 0)) {
              this.removeAttribute('crossorigin');
            }
            imgSrcDesc.set.call(this, val);
          }
        });
      }
    } catch (e) {}
  }

  // --- 2. Async Image Decoding & Native Video Routing ---
  function applyAsyncDecoding(root) {
    try {
      if (!root) return;
      if (root.tagName === 'IMG') {
        if (root.classList && root.classList.contains('cg-lb-img')) {
          root.decoding = 'sync';
          return;
        }
        root.decoding = 'async';
        return;
      }
      if (typeof root.querySelectorAll === 'function') {
        var imgs = root.querySelectorAll('img');
        for (var i = 0; i < imgs.length; i++) {
          if (imgs[i].classList && imgs[i].classList.contains('cg-lb-img')) {
            imgs[i].decoding = 'sync';
          } else {
            imgs[i].decoding = 'async';
          }
        }
      }
    } catch (e) {}
  }

  var lastForwardedVideoUrl = '';
  var lastForwardedVideoAt = 0;
  window.__cgVideoContext = null;
  window.__cgSwappingVideoUntil = 0;

  function showVideoLaunchBackdrop(posterUrl) {
    try {
      if (!document.body) return;
      var bd = document.getElementById('cg-video-launching-backdrop');
      if (!bd) {
        bd = document.createElement('div');
        bd.id = 'cg-video-launching-backdrop';
        document.body.appendChild(bd);
      }
      bd.innerHTML = '';
      if (posterUrl) {
        var img = document.createElement('img');
        img.alt = '';
        if (posterUrl.indexOf('files.cloudguard.site') !== -1) {
          img.crossOrigin = 'use-credentials';
        }
        img.src = posterUrl;
        bd.appendChild(img);
      }
      var spin = document.createElement('div');
      spin.className = 'cg-vid-launch-spin';
      bd.appendChild(spin);
    } catch (e) {}
  }

  window.__cgHideVideoLaunchBackdrop = function() {
    try {
      var bd = document.getElementById('cg-video-launching-backdrop');
      if (bd && bd.parentNode) {
        bd.parentNode.removeChild(bd);
      }
    } catch (e) {}
  };

  function getActiveVideoMediaList() {
    try {
      if (unifiedLightboxState && unifiedLightboxState.rootEl &&
          unifiedLightboxState.mediaItems && unifiedLightboxState.mediaItems.length) {
        return { mode: 'unified', items: unifiedLightboxState.mediaItems };
      }
      if (window.location.pathname === '/dashboard/photos' && trackedMediaItems && trackedMediaItems.length) {
        var photosList = [];
        for (var i = 0; i < trackedMediaItems.length; i++) {
          var tm = trackedMediaItems[i];
          if (!tm || !tm.id) continue;
          var reg = window.__cgFileRegistry.byId.get(String(tm.id)) || null;
          var name = (reg && reg.name) || tm.name || '';
          var mime = (reg && reg.mimeType) || tm.mimeType || '';
          photosList.push({
            _id: String(tm.id),
            name: name,
            mimeType: mime,
            size: reg ? reg.size : 0,
            thumbnailUrl: (reg && reg.thumbnailUrl) || '',
            isShared: false,
            isVideo: isVideoMediaInfo(name, mime)
          });
        }
        if (photosList.length > 0) {
          return { mode: 'photos', items: photosList };
        }
      }
      var domItems = buildRichMediaItemsFromView();
      return {
        mode: window.location.pathname === '/dashboard/photos' ? 'photos' : 'unified',
        items: domItems
      };
    } catch (e) {
      return { mode: 'photos', items: [] };
    }
  }

  function syncVideoContextForMedia(fileId, fileName, preferredMode) {
    try {
      var listObj = getActiveVideoMediaList();
      var items = listObj.items || [];
      var idx = -1;
      if (fileId) {
        for (var i = 0; i < items.length; i++) {
          if (String(items[i]._id || '') === String(fileId)) {
            idx = i;
            break;
          }
        }
      }
      if (idx === -1 && fileName) {
        idx = findMatchingMediaIndex(items, fileName);
      }
      if (items.length > 0 && idx !== -1) {
        window.__cgVideoContext = {
          mode: preferredMode || listObj.mode,
          items: items,
          index: idx
        };
      }
    } catch (e) {}
  }

  function launchNativeVideoForItem(item, list, idx, mode) {
    try {
      if (!item || !window.CloudGuardVideo) return false;
      window.__cgVideoContext = {
        mode: mode || (window.location.pathname === '/dashboard/photos' ? 'photos' : 'unified'),
        items: list || [item],
        index: idx >= 0 ? idx : 0
      };
      var poster = item.thumbnailUrl || '';
      if (!poster && item._id && window.__cgRecoveredThumbCache) {
        poster = window.__cgRecoveredThumbCache.get(String(item._id)) || '';
      }
      showVideoLaunchBackdrop(poster);
      runSlidingWindowPrefetch(window.__cgVideoContext.items, window.__cgVideoContext.index);

      var fId = String(item._id || '');
      if (typeof window.__cgPauseIdlePrewarm === 'function') {
        window.__cgPauseIdlePrewarm(1200);
      }
      var cached = fId ? window.__cgResolvedMediaCache.get(fId) : null;
      if (cached && cached.fullUrl) {
        lastForwardedVideoUrl = cached.fullUrl;
        lastForwardedVideoAt = Date.now();
        window.CloudGuardVideo.postMessage(JSON.stringify({
          url: cached.fullUrl,
          title: item.name || 'CloudGuard Video',
          fileId: fId,
          userAgent: navigator.userAgent || ''
        }));
        return true;
      }

      if (typeof resolveMediaSlideUrl === 'function' && fId) {
        resolveMediaSlideUrl(item).then(function(res) {
          if (res && res.fullUrl) {
            lastForwardedVideoUrl = res.fullUrl;
            lastForwardedVideoAt = Date.now();
            window.CloudGuardVideo.postMessage(JSON.stringify({
              url: res.fullUrl,
              title: item.name || 'CloudGuard Video',
              fileId: fId,
              userAgent: navigator.userAgent || ''
            }));
          } else {
            window.__cgHideVideoLaunchBackdrop();
          }
        }).catch(function() {
          window.__cgHideVideoLaunchBackdrop();
        });
        return true;
      }
      return false;
    } catch (e) {
      window.__cgHideVideoLaunchBackdrop();
      return false;
    }
  }

  window.__cgHandleVideoSwipe = function(dir) {
    try {
      var ctx = window.__cgVideoContext;
      if (!ctx || !ctx.items || !ctx.items.length) return;
      var step = dir === 'next' ? 1 : -1;
      var nextIdx = ctx.index + step;
      if (nextIdx < 0 || nextIdx >= ctx.items.length) return;

      var targetItem = ctx.items[nextIdx];
      ctx.index = nextIdx;
      runSlidingWindowPrefetch(ctx.items, nextIdx);

      if (targetItem.isVideo) {
        window.__cgSwappingVideoUntil = Date.now() + 1800;
        if (ctx.mode === 'photos') {
          var ov = document.querySelector('div.fixed.inset-0.z-50');
          if (ov) {
            var pBtn = ov.querySelector(step === 1 ? 'button[aria-label="Next item"]' : 'button[aria-label="Previous item"]');
            if (pBtn) pBtn.click();
          }
        } else if (unifiedLightboxState && unifiedLightboxState.rootEl) {
          unifiedLightboxState.currentIndex = nextIdx;
          syncUnifiedSlidesStage();
        }
        resolveMediaSlideUrl(targetItem).then(function(res) {
          if (!res || !res.fullUrl || !window.CloudGuardVideoNav) return;
          window.CloudGuardVideoNav.postMessage(JSON.stringify({
            op: 'swapVideo',
            url: res.fullUrl,
            title: targetItem.name || 'CloudGuard Video',
            fileId: String(targetItem._id || ''),
            userAgent: navigator.userAgent || ''
          }));
        }).catch(function() {});
        return;
      }

      // Transition Video -> Neighboring Photo: always land cleanly in unified lightbox
      window.__cgSwappingVideoUntil = Date.now() + 1800;
      if (unifiedLightboxState && unifiedLightboxState.rootEl) {
        unifiedLightboxState.currentIndex = nextIdx;
        syncUnifiedSlidesStage();
      } else {
        var photosOv = ctx.mode === 'photos' ? document.querySelector('div.fixed.inset-0.z-50') : null;
        if (photosOv) {
          photosOv.setAttribute('data-cg-suppressed-modal', '1');
        }
        openUnifiedFullscreenLightbox(ctx.items, nextIdx, photosOv);
      }
      window.__cgHideVideoLaunchBackdrop();
      if (window.CloudGuardVideoNav) {
        window.CloudGuardVideoNav.postMessage(JSON.stringify({ op: 'closeForPhoto' }));
      }
    } catch (e) {}
  };

  function resolveVideoTitle(video, src) {
    try {
      var explicitTitle =
        video.getAttribute('data-title') ||
        video.getAttribute('title') ||
        video.getAttribute('aria-label');
      if (explicitTitle && explicitTitle.trim()) {
        return explicitTitle.trim();
      }
      var modal = video.closest && video.closest('[role="dialog"], .fixed');
      if (modal) {
        var heading = modal.querySelector('h1, h2, h3, [title]');
        if (heading) {
          var t = heading.getAttribute('title') || heading.textContent;
          if (t && t.trim()) return t.trim();
        }
      }
      var parsed = new URL(src, window.location.href);
      var nameParam = parsed.searchParams.get('name');
      if (nameParam && nameParam.trim()) {
        return nameParam.trim();
      }
      var remoteParam = parsed.searchParams.get('url');
      if (remoteParam) {
        var remoteParsed = new URL(remoteParam);
        var rSegs = remoteParsed.pathname.split('/').filter(Boolean);
        if (rSegs.length > 0) return decodeURIComponent(rSegs[rSegs.length - 1]);
      }
      var segs = parsed.pathname.split('/').filter(Boolean);
      if (segs.length > 0) {
        return decodeURIComponent(segs[segs.length - 1]);
      }
    } catch (e) {}
    return 'CloudGuard Video';
  }

  function forwardVideoUrlToNative(videoEl, rawSrc) {
    try {
      if (!window.CloudGuardVideo) return false;
      if (videoEl && videoEl.closest && videoEl.closest('[data-cg-suppressed-modal="1"]')) {
        return true;
      }
      if (window.__cgSwappingVideoUntil && Date.now() < window.__cgSwappingVideoUntil) {
        return true;
      }
      if (typeof rawSrc !== 'string') return false;
      var trimmed = rawSrc.trim();
      if (trimmed.indexOf('http://') !== 0 && trimmed.indexOf('https://') !== 0) {
        return false;
      }

      var now = Date.now();
      if (trimmed === lastForwardedVideoUrl && (now - lastForwardedVideoAt) < 1500) {
        return true;
      }
      lastForwardedVideoUrl = trimmed;
      lastForwardedVideoAt = now;

      var title = resolveVideoTitle(videoEl, trimmed);
      var fId = signedUrlToFileIdMap.get(trimmed) || '';
      syncVideoContextForMedia(fId, title);
      var reg = fId ? window.__cgFileRegistry.byId.get(String(fId)) : null;
      var posterUrl = (reg && reg.thumbnailUrl) ||
        (videoEl && videoEl.getAttribute && videoEl.getAttribute('poster')) || '';
      showVideoLaunchBackdrop(posterUrl);
      if (typeof window.__cgPauseIdlePrewarm === 'function') {
        window.__cgPauseIdlePrewarm(1200);
      }
      window.CloudGuardVideo.postMessage(JSON.stringify({
        url: trimmed,
        title: title,
        fileId: fId,
        userAgent: navigator.userAgent || ''
      }));
      return true;
    } catch (e) {
      return false;
    }
  }

  window.__cgRefreshVideoForRetry = function(reqId, fileId) {
    try {
      var k = String(fileId || '').trim();
      if (!k) {
        if (window.CloudGuardVideoNav) {
          window.CloudGuardVideoNav.postMessage(JSON.stringify({
            op: 'retryFreshUrl',
            requestId: String(reqId || ''),
            fileId: '',
            url: ''
          }));
        }
        return;
      }
      window.__cgResolvedMediaCache.delete(k);
      signedUrlMemCache.delete(k);
      inFlightMediaResolutions.delete(k);
      var reg = window.__cgFileRegistry.byId.get(k);
      var isSharedFlag = reg ? Boolean(reg.isShared) : isSharedRouteActive();
      fetchSignedAccessForId(k, isSharedFlag, true).then(function(data) {
        var freshUrl = (data && (data.accessUrl || data.url || (data.file && data.file.url))) || '';
        if (window.CloudGuardVideoNav) {
          window.CloudGuardVideoNav.postMessage(JSON.stringify({
            op: 'retryFreshUrl',
            requestId: String(reqId || ''),
            fileId: k,
            url: freshUrl,
            userAgent: navigator.userAgent || ''
          }));
        }
      }).catch(function() {
        if (window.CloudGuardVideoNav) {
          window.CloudGuardVideoNav.postMessage(JSON.stringify({
            op: 'retryFreshUrl',
            requestId: String(reqId || ''),
            fileId: k,
            url: ''
          }));
        }
      });
    } catch (e) {}
  };

  function routeVideoToNative(video) {
    try {
      if (!video || !window.CloudGuardVideo) return;
      var ownerVideo = video.tagName === 'SOURCE'
        ? (video.closest ? video.closest('video') : video.parentElement) || video
        : video;
      var src = ownerVideo.currentSrc || ownerVideo.getAttribute('src') || ownerVideo.src || '';
      if ((!src || (src.indexOf('http://') !== 0 && src.indexOf('https://') !== 0)) && video.tagName === 'SOURCE') {
        src = video.getAttribute('src') || video.src || '';
      }
      if (!src || (src.indexOf('http://') !== 0 && src.indexOf('https://') !== 0)) {
        return;
      }

      if (typeof ownerVideo.pause === 'function') {
        ownerVideo.pause();
      }
      if (typeof ownerVideo.removeAttribute === 'function') {
        ownerVideo.removeAttribute('src');
      }
      if (video.tagName === 'SOURCE' && typeof video.removeAttribute === 'function') {
        video.removeAttribute('src');
      }

      forwardVideoUrlToNative(ownerVideo, src);
    } catch (e) {}
  }

  // Intercept HTMLVideoElement and HTMLSourceElement src before Chromium opens network streams / MediaCodec.
  (function installPreAllocVideoHooks() {
    try {
      var origRemoveAttr = Element.prototype.removeAttribute;

      function hookMediaProto(proto, isSourceElement) {
        if (!proto || proto.__cgVideoHookInstalled) return;
        proto.__cgVideoHookInstalled = true;

        var srcDesc = Object.getOwnPropertyDescriptor(proto, 'src');
        var origSetAttr = proto.setAttribute;

        proto.setAttribute = function(name, value) {
          if (String(name).toLowerCase() === 'src' && typeof value === 'string') {
            var valStr = value.trim();
            if (valStr.indexOf('http://') === 0 || valStr.indexOf('https://') === 0) {
              var videoTarget = isSourceElement
                ? ((this.closest && this.closest('video')) || this.parentElement || this)
                : this;
              origRemoveAttr.call(this, 'src');
              forwardVideoUrlToNative(videoTarget, valStr);
              return;
            }
          }
          return origSetAttr.apply(this, arguments);
        };

        if (srcDesc && srcDesc.set) {
          Object.defineProperty(proto, 'src', {
            configurable: true,
            get: srcDesc.get,
            set: function(value) {
              if (typeof value === 'string') {
                var valStr = value.trim();
                if (valStr.indexOf('http://') === 0 || valStr.indexOf('https://') === 0) {
                  var videoTarget = isSourceElement
                    ? ((this.closest && this.closest('video')) || this.parentElement || this)
                    : this;
                  origRemoveAttr.call(this, 'src');
                  forwardVideoUrlToNative(videoTarget, valStr);
                  return;
                }
              }
              srcDesc.set.call(this, value);
            }
          });
        }
      }

      if (window.HTMLVideoElement) hookMediaProto(HTMLVideoElement.prototype, false);
      if (window.HTMLSourceElement) hookMediaProto(HTMLSourceElement.prototype, true);
    } catch (e) {}
  })();

  function inspectVideosInTree(root) {
    try {
      if (!root) return;
      if (root.tagName === 'VIDEO' || root.tagName === 'SOURCE') {
        routeVideoToNative(root);
        return;
      }
      if (typeof root.querySelectorAll === 'function') {
        var videos = root.querySelectorAll('video, source');
        for (var i = 0; i < videos.length; i++) {
          routeVideoToNative(videos[i]);
        }
      }
    } catch (e) {}
  }

  applyAsyncDecoding(document);
  inspectVideosInTree(document);

  document.addEventListener('play', function(event) {
    if (event && event.target && event.target.tagName === 'VIDEO') {
      routeVideoToNative(event.target);
    }
  }, true);

  // --- 3. Media List Capture, Rich File Registry & Unified Full-Screen Lightbox ---
  window.__cgFileRegistry = window.__cgFileRegistry || {
    byId: new Map(),
    byName: new Map(),
    lists: { files: [], shared: [], recent: [] }
  };
  window.__cgResolvedMediaCache = window.__cgResolvedMediaCache || new Map();

  var MAX_RESOLVED_MEMORY_CACHE = 60;

  function revokeEvictedMediaBlobUrl(blobUrl) {
    try {
      if (!blobUrl || blobUrl.indexOf('blob:') !== 0) return;
      persistentBlobUrls.delete(blobUrl);
      blobStore.delete(blobUrl);
      heicBlobUrlCache.forEach(function(v, k) {
        if (v === blobUrl) heicBlobUrlCache.delete(k);
      });
      var revokeFn = typeof origRevokeObjectURL === 'function'
        ? origRevokeObjectURL
        : (window.URL && window.URL.revokeObjectURL);
      if (typeof revokeFn === 'function') {
        revokeFn.call(window.URL, blobUrl);
      }
    } catch (e) {}
  }

  function setResolvedMediaCacheEntry(fileId, entry) {
    if (!fileId || !entry) return;
    var k = String(fileId);
    if (window.__cgResolvedMediaCache.has(k)) {
      var prev = window.__cgResolvedMediaCache.get(k);
      if (prev && prev.fullUrl && prev.fullUrl !== entry.fullUrl && prev.fullUrl.indexOf('blob:') === 0) {
        revokeEvictedMediaBlobUrl(prev.fullUrl);
      }
      window.__cgResolvedMediaCache.delete(k);
    }
    window.__cgResolvedMediaCache.set(k, entry);
    while (window.__cgResolvedMediaCache.size > MAX_RESOLVED_MEMORY_CACHE) {
      var oldestKey = window.__cgResolvedMediaCache.keys().next().value;
      if (oldestKey === undefined) break;
      var oldestVal = window.__cgResolvedMediaCache.get(oldestKey);
      window.__cgResolvedMediaCache.delete(oldestKey);
      if (oldestVal && oldestVal.fullUrl && oldestVal.fullUrl.indexOf('blob:') === 0) {
        revokeEvictedMediaBlobUrl(oldestVal.fullUrl);
      }
    }
  }

  var trackedMediaItems = [];
  var lastAuthHeader = '';
  var lastApiOrigin = 'https://api.cloudguard.site';
  var inFlightMediaResolutions = new Map();
  var signedUrlToFileIdMap = new Map();

  // --- 3a. Persistent 25-Min Signed-URL Cache + Native Disk Cache Bridge + Sliding-Window Prefetch ---
  var SIGNED_URL_STORAGE_KEY = 'cg_signed_url_cache_v1';
  var SIGNED_URL_TTL_MS = 25 * 60 * 1000;
  var SIGNED_URL_EXPIRY_BUFFER_MS = 60 * 1000;
  var THUMBNAIL_URL_TTL_MS = 240 * 1000; // <= 240s safety margin for 300s backend-signed thumbnailUrls
  var signedUrlMemCache = new Map();
  var inFlightSignedAccessFetches = new Map();
  var signedUrlPersistTimer = null;
  var diskCachePending = new Map();
  var diskCacheBlobInFlight = new Map();
  var diskCacheReqSeq = 0;

  function hydrateSignedUrlCache() {
    try {
      var raw = window.localStorage.getItem(SIGNED_URL_STORAGE_KEY);
      if (!raw) return;
      var obj = JSON.parse(raw);
      if (!obj || typeof obj !== 'object') return;
      var now = Date.now();
      var keys = Object.keys(obj);
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        var v = obj[k];
        if (v && v.expiresAt > now + SIGNED_URL_EXPIRY_BUFFER_MS && (v.accessUrl || v.url)) {
          signedUrlMemCache.set(k, v);
          if (v.accessUrl) signedUrlToFileIdMap.set(v.accessUrl, k);
          if (v.url) signedUrlToFileIdMap.set(v.url, k);
        }
      }
    } catch (e) {}
  }
  hydrateSignedUrlCache();

  function schedulePersistSignedUrlCache() {
    if (signedUrlPersistTimer) return;
    signedUrlPersistTimer = setTimeout(function() {
      signedUrlPersistTimer = null;
      try {
        var now = Date.now();
        var entries = [];
        signedUrlMemCache.forEach(function(val, key) {
          if (val && val.expiresAt > now) {
            entries.push([key, val]);
          }
        });
        if (entries.length > 250) {
          entries = entries.slice(entries.length - 250);
        }
        var out = {};
        for (var i = 0; i < entries.length; i++) {
          out[entries[i][0]] = entries[i][1];
        }
        window.localStorage.setItem(SIGNED_URL_STORAGE_KEY, JSON.stringify(out));
      } catch (e) {}
    }, 250);
  }

  function getCachedSignedAccess(fileId) {
    if (!fileId) return null;
    var k = String(fileId);
    var entry = signedUrlMemCache.get(k);
    if (entry && entry.expiresAt > Date.now() + SIGNED_URL_EXPIRY_BUFFER_MS && (entry.accessUrl || entry.url)) {
      return entry;
    }
    if (entry) signedUrlMemCache.delete(k);
    return null;
  }

  function saveSignedAccessCache(fileId, payloadObj, isSharedReq) {
    if (!fileId || !payloadObj || typeof payloadObj !== 'object') return;
    var accessUrl = payloadObj.accessUrl || payloadObj.url || (payloadObj.file && payloadObj.file.url) || '';
    var downloadUrl = payloadObj.downloadUrl || '';
    if (!accessUrl && !downloadUrl) return;
    var key = String(fileId);
    var fileObj = payloadObj.file && typeof payloadObj.file === 'object' ? payloadObj.file : null;
    var fName = (fileObj && (fileObj.originalName || fileObj.name)) || payloadObj.originalName || payloadObj.name || '';
    var fMime = (fileObj && (fileObj.mimeType || fileObj.mimetype)) || payloadObj.mimeType || payloadObj.mimetype || '';
    var now = Date.now();
    var resolvedExpiry = now + SIGNED_URL_TTL_MS;
    if (payloadObj.expiresAt) {
      var parsedExp = Date.parse(payloadObj.expiresAt);
      if (!isNaN(parsedExp) && parsedExp > now + SIGNED_URL_EXPIRY_BUFFER_MS) {
        resolvedExpiry = Math.min(resolvedExpiry, parsedExp);
      }
    } else if (typeof payloadObj.expiresIn === 'number' && payloadObj.expiresIn > 120) {
      resolvedExpiry = Math.min(resolvedExpiry, now + payloadObj.expiresIn * 1000);
    }
    var resolvedThumbUrl = payloadObj.thumbnailUrl || (fileObj && fileObj.thumbnailUrl) || '';
    var record = {
      accessUrl: accessUrl,
      url: payloadObj.url || accessUrl,
      downloadUrl: downloadUrl,
      thumbnailUrl: resolvedThumbUrl,
      thumbnailExpiresAt: resolvedThumbUrl ? (now + THUMBNAIL_URL_TTL_MS) : 0,
      fileName: fName,
      mimeType: fMime,
      isVideo: isVideoMediaInfo(fName, fMime),
      isShared: Boolean(isSharedReq),
      rawPayload: payloadObj,
      expiresAt: resolvedExpiry
    };
    signedUrlMemCache.set(key, record);
    if (accessUrl) signedUrlToFileIdMap.set(accessUrl, key);
    if (record.url) signedUrlToFileIdMap.set(record.url, key);
    schedulePersistSignedUrlCache();
  }

  function base64ToUint8Array(b64) {
    var bin = window.atob(b64);
    var len = bin.length;
    var bytes = new Uint8Array(len);
    for (var i = 0; i < len; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
  }

  window.__cgMediaCacheReceiveInline = function(requestId, b64Data) {
    try {
      var entry = diskCachePending.get(requestId);
      if (!entry) return;
      diskCachePending.delete(requestId);
      if (entry.timer) clearTimeout(entry.timer);
      if (!b64Data) {
        entry.resolve(null);
        return;
      }
      var bytes = base64ToUint8Array(b64Data);
      entry.resolve(new Blob([bytes], { type: 'image/jpeg' }));
    } catch (e) {
      var fb = diskCachePending.get(requestId);
      if (fb) {
        diskCachePending.delete(requestId);
        if (fb.timer) clearTimeout(fb.timer);
        fb.resolve(null);
      }
    }
  };

  window.__cgMediaCacheReceiveChunk = function(requestId, offset, totalBytes, b64Chunk) {
    try {
      var entry = diskCachePending.get(requestId);
      if (!entry || !b64Chunk) return;
      entry.chunks.push(base64ToUint8Array(b64Chunk));
    } catch (e) {}
  };

  window.__cgMediaCacheFinish = function(requestId, success) {
    try {
      var entry = diskCachePending.get(requestId);
      if (!entry) return;
      diskCachePending.delete(requestId);
      if (entry.timer) clearTimeout(entry.timer);
      if (!success || !entry.chunks.length) {
        entry.resolve(null);
        return;
      }
      entry.resolve(new Blob(entry.chunks, { type: 'image/jpeg' }));
    } catch (e) {
      var fb = diskCachePending.get(requestId);
      if (fb) {
        diskCachePending.delete(requestId);
        if (fb.timer) clearTimeout(fb.timer);
        fb.resolve(null);
      }
    }
  };

  function requestDiskCachedJpegBlob(rawCacheKey) {
    if (!rawCacheKey || !window.CloudGuardMediaCache) return Promise.resolve(null);
    return new Promise(function(resolve) {
      var reqId = 'mc_' + (++diskCacheReqSeq) + '_' + Date.now();
      var timer = setTimeout(function() {
        if (diskCachePending.has(reqId)) {
          diskCachePending.delete(reqId);
          resolve(null);
        }
      }, 6000);
      diskCachePending.set(reqId, { resolve: resolve, timer: timer, chunks: [] });
      try {
        window.CloudGuardMediaCache.postMessage(JSON.stringify({
          op: 'getCachedJpeg',
          requestId: reqId,
          fileId: String(rawCacheKey)
        }));
      } catch (e) {
        clearTimeout(timer);
        diskCachePending.delete(reqId);
        resolve(null);
      }
    });
  }

  window.__cgGetDiskCachedImageBlobUrl = function(fileId) {
    if (!fileId || !window.CloudGuardMediaCache) return Promise.resolve(null);
    var k = String(fileId);
    if (window.__cgResolvedMediaCache.has(k)) {
      var mem = window.__cgResolvedMediaCache.get(k);
      if (mem && !mem.isVideo && mem.fullUrl) return Promise.resolve(mem.fullUrl);
    }
    if (diskCacheBlobInFlight.has(k)) {
      return diskCacheBlobInFlight.get(k);
    }

    var p = requestDiskCachedJpegBlob(k).then(function(blob) {
      diskCacheBlobInFlight.delete(k);
      if (!blob) return null;
      var createObjUrl = typeof origCreateObjectURL === 'function'
        ? origCreateObjectURL
        : window.URL.createObjectURL;
      var url = createObjUrl(blob);
      blobStore.set(url, blob);
      persistentBlobUrls.add(url);
      setResolvedMediaCacheEntry(k, {
        fullUrl: url,
        isVideo: false,
        timestamp: Date.now()
      });
      return url;
    }, function() {
      diskCacheBlobInFlight.delete(k);
      return null;
    });

    diskCacheBlobInFlight.set(k, p);
    return p;
  };

  function getDiskCachedThumbBlobUrl(fileId) {
    if (!fileId || !window.CloudGuardMediaCache) return Promise.resolve(null);
    var k = String(fileId);
    if (window.__cgRecoveredThumbCache && window.__cgRecoveredThumbCache.has(k)) {
      return Promise.resolve(window.__cgRecoveredThumbCache.get(k));
    }
    var thumbKey = 'thumb_' + k;
    return requestDiskCachedJpegBlob(thumbKey).then(function(blob) {
      if (!blob) return null;
      var createObjUrl = typeof origCreateObjectURL === 'function'
        ? origCreateObjectURL
        : window.URL.createObjectURL;
      var url = createObjUrl(blob);
      blobStore.set(url, blob);
      persistentBlobUrls.add(url);
      return url;
    }).catch(function() {
      return null;
    });
  }

  function saveDiskCachedJpegBuffer(fileId, rawBuffer) {
    try {
      if (!fileId || !rawBuffer || !window.CloudGuardMediaCache) return;
      var uint8 = rawBuffer instanceof Uint8Array ? rawBuffer : new Uint8Array(rawBuffer);
      if (uint8.byteLength < 64 || uint8.byteLength > 24 * 1024 * 1024) return;
      var b64Chunks = uint8ToBase64Chunks(uint8);
      if (b64Chunks.length === 1) {
        window.CloudGuardMediaCache.postMessage(JSON.stringify({
          op: 'saveCachedJpeg',
          fileId: String(fileId),
          base64Data: b64Chunks[0]
        }));
      } else if (b64Chunks.length > 1 && window.CloudGuardHeic) {
        var transferId = 'save_' + String(fileId) + '_' + Date.now();
        for (var c = 0; c < b64Chunks.length; c++) {
          window.CloudGuardHeic.postMessage(JSON.stringify({
            op: 'appendChunk',
            transferId: transferId,
            base64Chunk: b64Chunks[c],
            reset: c === 0
          }));
        }
        window.CloudGuardMediaCache.postMessage(JSON.stringify({
          op: 'saveCachedJpeg',
          fileId: String(fileId),
          transferId: transferId
        }));
      }
    } catch (e) {}
  }

  function requestVideoHeadPrefetch(signedUrl, fileId) {
    try {
      if (!signedUrl || !fileId || !window.CloudGuardMediaCache) return;
      if (signedUrl.indexOf('http://') !== 0 && signedUrl.indexOf('https://') !== 0) return;
      window.CloudGuardMediaCache.postMessage(JSON.stringify({
        op: 'prefetchVideoHead',
        url: signedUrl,
        cacheKey: String(fileId),
        maxBytes: 1048576
      }));
    } catch (e) {}
  }

  function normalizeFileKey(name) {
    return String(name || '').trim().toLowerCase();
  }

  function isVideoMediaInfo(name, mimeType) {
    var mime = String(mimeType || '').toLowerCase();
    if (mime.indexOf('video/') === 0) return true;
    return /\.(mp4|mov|webm|mkv|avi|m4v|3gp)$/i.test(String(name || '').trim());
  }

  function getFreshThumbnailUrl(entry) {
    if (!entry || !entry.thumbnailUrl) return '';
    if (entry.thumbnailExpiresAt && Date.now() >= entry.thumbnailExpiresAt) {
      return '';
    }
    return entry.thumbnailUrl;
  }

  function registerFileEntry(rawItem, isSharedFlag) {
    try {
      if (!rawItem || typeof rawItem !== 'object') return null;
      var id = rawItem._id || rawItem.id;
      if (!id) return null;
      var name = String(rawItem.originalName || rawItem.name || '');
      var prev = window.__cgFileRegistry.byId.get(String(id)) || {};
      var now = Date.now();
      var incomingThumb = rawItem.thumbnailUrl || rawItem.thumbnail || '';
      var prevFreshThumb = getFreshThumbnailUrl(prev);
      var finalThumb = incomingThumb || prevFreshThumb || '';
      var finalThumbExp = incomingThumb
        ? (now + THUMBNAIL_URL_TTL_MS)
        : (prevFreshThumb ? (prev.thumbnailExpiresAt || (now + THUMBNAIL_URL_TTL_MS)) : 0);
      var entry = {
        _id: String(id),
        name: name || prev.name || '',
        originalName: String(rawItem.originalName || prev.originalName || name || ''),
        mimeType: String(rawItem.mimeType || rawItem.mimetype || prev.mimeType || ''),
        size: Number(rawItem.size !== undefined ? rawItem.size : (prev.size || 0)),
        thumbnailUrl: finalThumb,
        thumbnailExpiresAt: finalThumbExp,
        accessUrl: rawItem.accessUrl || rawItem.url || prev.accessUrl || '',
        isShared: isSharedFlag !== undefined ? Boolean(isSharedFlag) : Boolean(rawItem.isShared || prev.isShared),
        isMalicious: Boolean(rawItem.isMalicious || rawItem.status === 'Malicious' || rawItem.status === 'malware' || rawItem.securityStatus === 'threat_purged')
      };
      window.__cgFileRegistry.byId.set(entry._id, entry);
      if (entry.name) {
        window.__cgFileRegistry.byName.set(normalizeFileKey(entry.name), entry);
      }
      if (entry.originalName && entry.originalName !== entry.name) {
        window.__cgFileRegistry.byName.set(normalizeFileKey(entry.originalName), entry);
      }
      return entry;
    } catch (e) {
      return null;
    }
  }

  function recordApiOriginFromUrl(rawUrl) {
    try {
      if (!rawUrl || String(rawUrl).indexOf('/api/') === -1) return;
      var parsed = new URL(String(rawUrl), window.location.href);
      if (parsed.origin && parsed.origin.indexOf('http') === 0) {
        lastApiOrigin = parsed.origin;
      }
    } catch (e) {}
  }

  function getActiveAuthHeader() {
    if (lastAuthHeader) return lastAuthHeader;
    try {
      var keys = ['token', 'accessToken', 'authToken'];
      for (var i = 0; i < keys.length; i++) {
        var t = window.localStorage.getItem(keys[i]);
        if (t && t !== 'null' && t !== 'undefined' && t !== 'cookie-session') {
          return t.indexOf('Bearer ') === 0 ? t : ('Bearer ' + t);
        }
      }
    } catch (e) {}
    return '';
  }

  function isHeicAssetInfo(fileName, mimeType, rawUrl) {
    var mime = String(mimeType || '').toLowerCase();
    if (mime === 'image/heic' || mime === 'image/heif' || mime === 'image/heic-sequence' || mime === 'image/heif-sequence') {
      return true;
    }
    var cleanName = String(fileName || '').toLowerCase().trim();
    if (/\.(heic|heif)(\.(heic|heif))*(\?|#|$)/i.test(cleanName)) {
      return true;
    }
    if (rawUrl) {
      try {
        var parsedUrl = new URL(String(rawUrl), window.location.href);
        if (/\.(heic|heif)(\.(heic|heif))*$/i.test(parsedUrl.pathname.toLowerCase())) {
          return true;
        }
        var disp = parsedUrl.searchParams.get('response-content-disposition') || '';
        if (/\.(heic|heif)(\.(heic|heif))*(["';\s]|$)/i.test(disp)) {
          return true;
        }
      } catch (e) {}
    }
    return false;
  }

  function captureMediaListFromResponse(url, rawText) {
    try {
      if (!url || !rawText) return;
      var u = String(url);
      var isPhotosEndpoint = u.indexOf('/api/photos') !== -1;
      var isFilesEndpoint = u.indexOf('/api/files') !== -1 &&
        u.indexOf('/access') === -1 &&
        u.indexOf('/download') === -1 &&
        u.indexOf('/storage-stats') === -1;
      var isSharedEndpoint = u.indexOf('/api/shares/') !== -1 &&
        u.indexOf('/access') === -1 &&
        u.indexOf('/download-manifest') === -1;
      if (!isPhotosEndpoint && !isFilesEndpoint && !isSharedEndpoint) {
        return;
      }

      var parsed = typeof rawText === 'string' ? JSON.parse(rawText) : rawText;
      var rawFiles = [];
      if (Array.isArray(parsed)) {
        rawFiles = parsed;
      } else if (parsed && typeof parsed === 'object') {
        if (Array.isArray(parsed.photos)) rawFiles = parsed.photos;
        else if (Array.isArray(parsed.files)) rawFiles = parsed.files;
        else if (Array.isArray(parsed.items)) {
          for (var x = 0; x < parsed.items.length; x++) {
            var it = parsed.items[x];
            if (it && it.item && it.itemType !== 'folder') {
              rawFiles.push(it.item);
            }
          }
        }
      }

      if (!rawFiles || rawFiles.length === 0) return;

      var normalized = [];
      for (var i = 0; i < rawFiles.length; i++) {
        var item = rawFiles[i];
        var registered = registerFileEntry(item, isSharedEndpoint && u.indexOf('/by-me') === -1);
        if (!registered) continue;
        normalized.push({
          id: registered._id,
          name: registered.name,
          mimeType: registered.mimeType
        });
      }

      if (normalized.length > 0 && isPhotosEndpoint) {
        window.__cgPhotosList = [];
        for (var pIdx = 0; pIdx < rawFiles.length; pIdx++) {
          var rf = rawFiles[pIdx];
          if (!rf || !(rf._id || rf.id)) continue;
          var thumbStr = rf.thumbnailUrl || rf.thumbnail || '';
          window.__cgPhotosList.push({
            _id: String(rf._id || rf.id),
            id: String(rf._id || rf.id),
            name: String(rf.originalName || rf.name || ''),
            originalName: String(rf.originalName || rf.name || ''),
            mimeType: String(rf.mimeType || rf.mimetype || ''),
            size: Number(rf.size || 0),
            thumbnailUrl: thumbStr,
            thumbnailExpiresAt: thumbStr ? (Date.now() + THUMBNAIL_URL_TTL_MS) : 0,
            createdAt: rf.createdAt || rf.uploadedAt || ''
          });
        }
        trackedMediaItems = normalized;
      } else if (normalized.length > 0 && isFilesEndpoint) {
        if (u.indexOf('recent=true') !== -1) {
          window.__cgFileRegistry.lists.recent = normalized;
        } else {
          window.__cgFileRegistry.lists.files = normalized;
        }
        if (!trackedMediaItems.length) trackedMediaItems = normalized;
      } else if (normalized.length > 0 && isSharedEndpoint) {
        window.__cgFileRegistry.lists.shared = normalized;
      }
      if (typeof window.__cgScheduleThumbScan === 'function') {
        window.__cgScheduleThumbScan();
      }
      if (typeof window.__cgScheduleIdlePrewarm === 'function') {
        window.__cgScheduleIdlePrewarm(250);
      }
    } catch (e) {}
  }

  function parseAccessPayloadInfo(url, rawText) {
    try {
      if (!url || !rawText) return null;
      var u = String(url);
      var match = u.match(/\/api\/(?:files|shares\/file)\/([^/?]+)\/access/i);
      if (!match || u.indexOf('download=true') !== -1) {
        return null;
      }
      var isSharedReq = u.indexOf('/api/shares/file/') !== -1;
      var fileId = match[1];
      var parsed = typeof rawText === 'string' ? JSON.parse(rawText) : null;
      if (!parsed || typeof parsed !== 'object') return null;

      var fileObj = parsed.file && typeof parsed.file === 'object' ? parsed.file : null;
      if (fileObj) {
        registerFileEntry(fileObj, isSharedReq);
      }

      var reg = window.__cgFileRegistry.byId.get(String(fileId));
      var fileName =
        (fileObj && (fileObj.originalName || fileObj.name)) ||
        parsed.originalName ||
        parsed.name ||
        (reg && reg.name) ||
        '';
      var mimeType =
        (fileObj && (fileObj.mimeType || fileObj.mimetype)) ||
        parsed.mimeType ||
        parsed.mimetype ||
        (reg && reg.mimeType) ||
        '';

      if (!fileName || !mimeType) {
        for (var i = 0; i < trackedMediaItems.length; i++) {
          if (trackedMediaItems[i].id === String(fileId)) {
            if (!fileName) fileName = trackedMediaItems[i].name;
            if (!mimeType) mimeType = trackedMediaItems[i].mimeType;
            break;
          }
        }
      }

      var candidateUrl = parsed.accessUrl || parsed.url || (fileObj && fileObj.url) || '';
      saveSignedAccessCache(fileId, parsed, isSharedReq);
      var isHeic = isHeicAssetInfo(fileName, mimeType, candidateUrl);
      var isVideo = isVideoMediaInfo(fileName, mimeType);
      if (candidateUrl && isVideo) {
        setResolvedMediaCacheEntry(String(fileId), {
          fullUrl: candidateUrl,
          isVideo: true,
          timestamp: Date.now()
        });
      }

      return {
        fileId: String(fileId),
        parsed: parsed,
        fileObj: fileObj,
        fileName: fileName,
        mimeType: mimeType,
        candidateUrl: candidateUrl,
        isHeic: isHeic,
        isVideo: isVideo,
        isShared: isSharedReq
      };
    } catch (e) {
      return null;
    }
  }

  var prefetchQueue = [];
  var prefetchActiveCount = 0;
  var prefetchQueuedIds = new Set();
  var MAX_PREFETCH_CONCURRENCY = 2;

  function drainPredictivePrefetchQueue() {
    while (prefetchActiveCount < MAX_PREFETCH_CONCURRENCY && prefetchQueue.length > 0) {
      var taskItem = prefetchQueue.shift();
      if (!taskItem || !taskItem._id) continue;
      var tId = String(taskItem._id);
      if (window.__cgResolvedMediaCache.has(tId) && !taskItem.isVideo) {
        prefetchQueuedIds.delete(tId);
        continue;
      }
      prefetchActiveCount++;
      (function(targetItem, idKey) {
        var runPromise = resolveMediaSlideUrl(targetItem).then(function(res) {
          if (targetItem.isVideo && res && res.fullUrl) {
            requestVideoHeadPrefetch(res.fullUrl, idKey);
          }
        }).catch(function() {});

        Promise.resolve(runPromise).then(function() {
          prefetchActiveCount = Math.max(0, prefetchActiveCount - 1);
          prefetchQueuedIds.delete(idKey);
          drainPredictivePrefetchQueue();
        });
      })(taskItem, tId);
    }
  }

  function enqueuePredictivePrefetch(item) {
    if (!item || !item._id) return;
    var fId = String(item._id);
    if (prefetchQueuedIds.has(fId)) return;
    if (window.__cgResolvedMediaCache.has(fId) && !item.isVideo) return;
    if (prefetchedHeicIds.has(fId) && !item.isVideo) return;
    prefetchQueuedIds.add(fId);
    prefetchQueue.push(item);
    drainPredictivePrefetchQueue();
  }

  function runSlidingWindowPrefetch(list, centerIndex) {
    try {
      if (!list || !list.length || centerIndex < 0 || centerIndex >= list.length) return;
      var offsets = [1, 2, 3, 4, -1, -2];
      for (var k = 0; k < offsets.length; k++) {
        var idx = centerIndex + offsets[k];
        if (idx < 0 || idx >= list.length) continue;
        var raw = list[idx];
        if (!raw) continue;
        var id = raw._id || raw.id;
        if (!id) continue;
        var name = raw.originalName || raw.name || '';
        var mime = raw.mimeType || '';
        var isVid = Boolean(raw.isVideo || isVideoMediaInfo(name, mime));
        // Video head prefetch focuses strictly on current/upcoming (+1, +2) slots
        if (isVid && offsets[k] !== 1 && offsets[k] !== 2) continue;
        enqueuePredictivePrefetch({
          _id: String(id),
          name: name,
          mimeType: mime,
          isShared: Boolean(raw.isShared),
          isVideo: isVid
        });
      }
    } catch (e) {}
  }

  function triggerAdjacentHeicPrefetch(fileId, accessReqUrl) {
    try {
      recordApiOriginFromUrl(accessReqUrl);
      if (!fileId) return;
      var list = trackedMediaItems.length
        ? trackedMediaItems
        : (isSharedRouteActive() ? window.__cgFileRegistry.lists.shared : window.__cgFileRegistry.lists.files);
      if (!list || !list.length) return;
      var idx = -1;
      for (var i = 0; i < list.length; i++) {
        if (String(list[i].id || list[i]._id) === String(fileId)) {
          idx = i;
          break;
        }
      }
      if (idx !== -1) {
        runSlidingWindowPrefetch(list, idx);
      }
    } catch (e) {}
  }

  function handleAccessPayloadObserved(url, rawText) {
    var info = parseAccessPayloadInfo(url, rawText);
    if (info && info.fileId) {
      if (info.isVideo && info.candidateUrl) {
        requestVideoHeadPrefetch(info.candidateUrl, info.fileId);
      }
      triggerAdjacentHeicPrefetch(info.fileId, url);
    }
  }

  // --- Instagram-Style Idle Feed Pre-Warming (Visible + Next 12 Upcoming Photos, Max 2 Workers) ---
  window.__cgIdlePrewarmQueue = [];
  var idlePrewarmQueuedIds = new Set();
  var idlePrewarmCompletedIds = new Set();
  var idlePrewarmActiveCount = 0;
  var MAX_IDLE_PREWARM_CONCURRENCY = 2;
  var idlePrewarmPausedUntil = 0;
  var isUserInteracting = false;
  var idlePrewarmResumeTimer = null;
  var idlePrewarmScheduleTimer = null;

  function isIdlePrewarmAllowed() {
    if (window.__cgFastScrubbing) return false;
    if (isUserInteracting) return false;
    if (Date.now() < idlePrewarmPausedUntil) return false;
    if (document.getElementById('cg-fullscreen-media-lightbox')) return false;
    if (document.getElementById('cg-video-launching-backdrop')) return false;
    var p = window.location.pathname;
    return p === '/dashboard' || p === '/dashboard/photos';
  }

  function drainIdlePrewarmQueue() {
    if (!isIdlePrewarmAllowed()) return;
    while (idlePrewarmActiveCount < MAX_IDLE_PREWARM_CONCURRENCY && window.__cgIdlePrewarmQueue.length > 0) {
      var taskItem = window.__cgIdlePrewarmQueue.shift();
      if (!taskItem || !taskItem._id || taskItem.isVideo) continue;
      var fId = String(taskItem._id);
      if (idlePrewarmCompletedIds.has(fId) || window.__cgResolvedMediaCache.has(fId)) {
        idlePrewarmCompletedIds.add(fId);
        idlePrewarmQueuedIds.delete(fId);
        continue;
      }
      idlePrewarmActiveCount++;
      (function(targetItem, idKey) {
        var workPromise = (typeof window.__cgLoadAndCacheFullImage === 'function'
          ? window.__cgLoadAndCacheFullImage(targetItem, false)
          : resolveMediaSlideUrl(targetItem)
        ).then(function() {
          idlePrewarmCompletedIds.add(idKey);
        }).catch(function() {});

        Promise.resolve(workPromise).then(function() {
          setTimeout(function() {
            idlePrewarmActiveCount = Math.max(0, idlePrewarmActiveCount - 1);
            idlePrewarmQueuedIds.delete(idKey);
            drainIdlePrewarmQueue();
          }, 120);
        });
      })(taskItem, fId);
    }
  }

  window.__cgPauseIdlePrewarm = function(cooldownMs) {
    var waitMs = cooldownMs || 600;
    isUserInteracting = true;
    idlePrewarmPausedUntil = Math.max(idlePrewarmPausedUntil, Date.now() + waitMs);
    if (idlePrewarmResumeTimer) clearTimeout(idlePrewarmResumeTimer);
    idlePrewarmResumeTimer = setTimeout(function() {
      idlePrewarmResumeTimer = null;
      isUserInteracting = false;
      drainIdlePrewarmQueue();
    }, waitMs);
  };

  function enqueueVisibleAndUpcomingPrewarm() {
    try {
      if (!isIdlePrewarmAllowed()) return;
      var items = buildRichMediaItemsFromView();
      if (!items || !items.length) return;
      var vh = window.innerHeight || 700;
      var firstVisibleIdx = -1;
      var lastVisibleIdx = -1;
      for (var i = 0; i < items.length; i++) {
        var el = items[i].domEl;
        if (!el || typeof el.getBoundingClientRect !== 'function') continue;
        var r = el.getBoundingClientRect();
        if (r.bottom > 40 && r.top < vh) {
          if (firstVisibleIdx === -1) firstVisibleIdx = i;
          lastVisibleIdx = i;
        }
      }
      if (firstVisibleIdx === -1) {
        firstVisibleIdx = 0;
        lastVisibleIdx = Math.min(items.length - 1, 5);
      }
      var endIdx = Math.min(items.length - 1, lastVisibleIdx + 12);
      for (var k = firstVisibleIdx; k <= endIdx; k++) {
        var it = items[k];
        if (!it || !it._id || it.isVideo || it.isMalicious) continue;
        // Skip background full-res download + CloudGuardHeic chunked decode when grid item already has a valid lightweight thumbnailUrl
        if (getFreshThumbnailUrl(it)) continue;
        var idKey = String(it._id);
        if (idlePrewarmCompletedIds.has(idKey) ||
            idlePrewarmQueuedIds.has(idKey) ||
            window.__cgResolvedMediaCache.has(idKey)) {
          continue;
        }
        idlePrewarmQueuedIds.add(idKey);
        window.__cgIdlePrewarmQueue.push(it);
      }
      drainIdlePrewarmQueue();
    } catch (e) {}
  }

  window.__cgScheduleIdlePrewarm = function(delayMs) {
    if (idlePrewarmScheduleTimer) clearTimeout(idlePrewarmScheduleTimer);
    idlePrewarmScheduleTimer = setTimeout(function() {
      idlePrewarmScheduleTimer = null;
      enqueueVisibleAndUpcomingPrewarm();
    }, delayMs || 220);
  };

  if (!window.__cgIdleInteractionListenersAttached) {
    window.__cgIdleInteractionListenersAttached = true;
    document.addEventListener('touchstart', function() {
      window.__cgPauseIdlePrewarm(600);
    }, { capture: true, passive: true });
    document.addEventListener('touchmove', function() {
      window.__cgPauseIdlePrewarm(600);
    }, { capture: true, passive: true });
    document.addEventListener('pointerdown', function() {
      window.__cgPauseIdlePrewarm(600);
    }, { capture: true, passive: true });
  }

  // Gallery scroll predictive prefetch (+1, +2, +3 ahead) + Instagram idle feed pre-warming
  var galleryScrollPrefetchTimer = null;
  var lastScrollPauseTick = 0;
  window.addEventListener('scroll', function() {
    var now = Date.now();
    if (now - lastScrollPauseTick >= 200) {
      lastScrollPauseTick = now;
      window.__cgPauseIdlePrewarm(600);
    }
    if (galleryScrollPrefetchTimer) clearTimeout(galleryScrollPrefetchTimer);
    galleryScrollPrefetchTimer = setTimeout(function() {
      galleryScrollPrefetchTimer = null;
      enqueueVisibleAndUpcomingPrewarm();
    }, 180);
  }, { passive: true });

  // --- 3b. Unified Full-Screen Lightbox (My Files + Shared with me) ---
  var unifiedLightboxState = {
    rootEl: null,
    stageEl: null,
    topBarEl: null,
    bottomBarEl: null,
    titleEl: null,
    counterEl: null,
    metaEl: null,
    downloadBtnEl: null,
    deleteBtnEl: null,
    slides: [],
    mediaItems: [],
    currentIndex: 0,
    isAnimating: false,
    isChromeHidden: false,
    singleTapTimer: null,
    suppressedModalEl: null
  };

  function setUnifiedChromeHidden(hidden) {
    var st = unifiedLightboxState;
    st.isChromeHidden = Boolean(hidden);
    if (st.singleTapTimer) {
      clearTimeout(st.singleTapTimer);
      st.singleTapTimer = null;
    }
    if (st.rootEl) {
      if (st.isChromeHidden) st.rootEl.classList.add('cg-lb-immersive');
      else st.rootEl.classList.remove('cg-lb-immersive');
    }
  }

  function isTargetDashboardMediaView() {
    try {
      if (window.location.pathname !== '/dashboard') return false;
      var sp = new URLSearchParams(window.location.search || '');
      var view = sp.get('view');
      if (view === 'settings' || view === 'bin') return false;
      return true;
    } catch (e) {
      return false;
    }
  }

  window.__cgRefreshVideoForRetry = function(reqId, fileId) {
    try {
      var k = String(fileId || '').trim();
      if (!k) {
        if (window.CloudGuardVideoNav) {
          window.CloudGuardVideoNav.postMessage(JSON.stringify({
            op: 'retryFreshUrl',
            requestId: String(reqId || ''),
            fileId: '',
            url: ''
          }));
        }
        return;
      }
      window.__cgResolvedMediaCache.delete(k);
      signedUrlMemCache.delete(k);
      inFlightMediaResolutions.delete(k);
      var reg = window.__cgFileRegistry.byId.get(k);
      var isSharedFlag = reg ? Boolean(reg.isShared) : isSharedRouteActive();
      fetchSignedAccessForId(k, isSharedFlag, true).then(function(data) {
        var freshUrl = (data && (data.accessUrl || data.url || (data.file && data.file.url))) || '';
        if (window.CloudGuardVideoNav) {
          window.CloudGuardVideoNav.postMessage(JSON.stringify({
            op: 'retryFreshUrl',
            requestId: String(reqId || ''),
            fileId: k,
            url: freshUrl,
            userAgent: navigator.userAgent || ''
          }));
        }
      }).catch(function() {
        if (window.CloudGuardVideoNav) {
          window.CloudGuardVideoNav.postMessage(JSON.stringify({
            op: 'retryFreshUrl',
            requestId: String(reqId || ''),
            fileId: k,
            url: ''
          }));
        }
      });
    } catch (e) {}
  };

  function isSharedRouteActive() {
    try {
      var sp = new URLSearchParams(window.location.search || '');
      if (sp.get('tab') === 'shared' || sp.get('view') === 'shared') return true;
      var mainEl = document.querySelector('main');
      var h2 = mainEl && mainEl.querySelector('h2');
      if (h2 && /shared with me|shared by me/i.test(h2.textContent || '')) return true;
    } catch (e) {}
    return false;
  }

  function formatLightboxBytes(bytes) {
    var b = Number(bytes || 0);
    if (!b || b <= 0) return '';
    if (b < 1024) return b + ' B';
    if (b < 1024 * 1024) return (b / 1024).toFixed(1) + ' KB';
    if (b < 1024 * 1024 * 1024) return (b / (1024 * 1024)).toFixed(1) + ' MB';
    return (b / (1024 * 1024 * 1024)).toFixed(2) + ' GB';
  }

  function buildRichMediaItemsFromView() {
    if (window.location.pathname === '/dashboard/photos' &&
        Array.isArray(window.__cgPhotosList) && window.__cgPhotosList.length > 0) {
      var photosOut = [];
      var domCards = null;
      try {
        var mainEl = document.querySelector('main');
        if (mainEl) {
          domCards = mainEl.querySelectorAll('div.group.relative.aspect-square');
        }
      } catch (e) {}
      for (var p = 0; p < window.__cgPhotosList.length; p++) {
        var pi = window.__cgPhotosList[p];
        var regP = window.__cgFileRegistry.byId.get(String(pi._id)) || null;
        var cardEl = (domCards && domCards.length === window.__cgPhotosList.length) ? domCards[p] : null;
        var cardImg = cardEl && cardEl.querySelector ? cardEl.querySelector('img') : null;
        var cardThumb = (cardImg && cardImg.naturalWidth > 0) ? (cardImg.currentSrc || cardImg.src || '') : '';
        var pName = (regP && regP.name) || pi.originalName || pi.name || '';
        var pMime = (regP && regP.mimeType) || pi.mimeType || '';
        photosOut.push({
          _id: String(pi._id),
          name: pName,
          mimeType: pMime,
          size: Number((regP && regP.size) || pi.size || 0),
          thumbnailUrl: getFreshThumbnailUrl(regP) || getFreshThumbnailUrl(pi) || cardThumb || '',
          thumbnailExpiresAt: (regP && regP.thumbnailExpiresAt) || pi.thumbnailExpiresAt || 0,
          isShared: false,
          isVideo: isVideoMediaInfo(pName, pMime),
          isMalicious: regP ? Boolean(regP.isMalicious) : false,
          domEl: cardEl
        });
      }
      return photosOut;
    }

    var domItems = collectViewMediaItems();
    var sharedRoute = isSharedRouteActive();
    var out = [];
    for (var i = 0; i < domItems.length; i++) {
      var d = domItems[i];
      var reg = window.__cgFileRegistry.byName.get(normalizeFileKey(d.name)) || null;
      var thumbImg = d.el && d.el.querySelector ? d.el.querySelector('img') : null;
      var domThumb = thumbImg ? (thumbImg.getAttribute('src') || '') : '';
      var itemId = reg ? reg._id : '';
      var mime = reg ? reg.mimeType : '';
      var isSharedItem = reg ? Boolean(reg.isShared) : sharedRoute;
      if (sharedRoute && d.el && d.el.querySelector && d.el.querySelector('[data-shared-menu-trigger="true"]')) {
        // Items in Shared with me (or Shared by me) have shared menu triggers
        isSharedItem = sharedRoute && !/shared with /i.test(d.el.textContent || '');
      }
      out.push({
        _id: itemId,
        name: d.name,
        mimeType: mime,
        size: reg ? reg.size : 0,
        thumbnailUrl: getFreshThumbnailUrl(reg) || domThumb || '',
        thumbnailExpiresAt: (reg && reg.thumbnailExpiresAt) || 0,
        isShared: isSharedItem,
        isVideo: isVideoMediaInfo(d.name, mime),
        isMalicious: reg ? Boolean(reg.isMalicious) : false,
        domEl: d.el
      });
    }
    return out;
  }

  function fetchSignedMediaResponse(signedUrl, fetchFn, timeoutMs) {
    var needsCreds = signedUrl.indexOf('cloudguard.site') !== -1;
    var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = null;
    if (ctrl && timeoutMs > 0) {
      timer = setTimeout(function() {
        try { ctrl.abort(); } catch (e) {}
      }, timeoutMs);
    }
    var opts = {
      credentials: needsCreds ? 'include' : 'omit',
      cache: 'no-store'
    };
    if (ctrl) opts.signal = ctrl.signal;
    return fetchFn.call(window, signedUrl, opts).then(function(resp) {
      if (timer) clearTimeout(timer);
      if (!resp || !resp.ok) {
        throw new Error('HTTP ' + (resp ? resp.status : 'ERR') + ' fetching media');
      }
      return resp;
    }, function(err) {
      if (timer) clearTimeout(timer);
      throw err;
    });
  }

  function verifyDecodedImageUrl(targetUrl, timeoutMs) {
    return new Promise(function(resolve, reject) {
      var img = new Image();
      if (targetUrl.indexOf('blob:') !== 0 && targetUrl.indexOf('data:') !== 0 &&
          targetUrl.indexOf('files.cloudguard.site') !== -1) {
        img.crossOrigin = 'use-credentials';
      }
      var settled = false;
      var waitMs = timeoutMs || 8000;
      var timer = setTimeout(function() {
        if (settled) return;
        settled = true;
        reject(new Error('Image load timeout'));
      }, waitMs);

      function finishOk() {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(targetUrl);
      }

      function finishErr() {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(new Error('Image decode failed'));
      }

      img.onload = function() {
        if (!img.naturalWidth || img.naturalWidth <= 0) {
          finishErr();
          return;
        }
        if (typeof img.decode === 'function') {
          img.decode().then(finishOk, function() {
            if (img.naturalWidth > 0) finishOk();
            else finishErr();
          });
        } else {
          finishOk();
        }
      };
      img.onerror = finishErr;
      img.src = targetUrl;
      if (img.complete && img.naturalWidth > 0) {
        img.onload();
      }
    });
  }

  function fetchSignedAccessForId(fileId, isShared, forceRefresh) {
    var k = String(fileId || '');
    var flightKey = k + ':' + (isShared ? '1' : '0');
    if (!forceRefresh) {
      var cachedSigned = getCachedSignedAccess(k);
      if (cachedSigned && cachedSigned.rawPayload) {
        return Promise.resolve(cachedSigned.rawPayload);
      }
      if (inFlightSignedAccessFetches.has(flightKey)) {
        return inFlightSignedAccessFetches.get(flightKey);
      }
    } else {
      signedUrlMemCache.delete(k);
    }
    var fetchFn = typeof origFetch === 'function' ? origFetch : window.fetch;
    var authHeader = getActiveAuthHeader();
    var accessEndpoint = isShared
      ? (lastApiOrigin + '/api/shares/file/' + encodeURIComponent(k) + '/access')
      : (lastApiOrigin + '/api/files/' + encodeURIComponent(k) + '/access');
    var reqPromise = fetchFn.call(window, accessEndpoint, {
      credentials: 'include',
      headers: authHeader ? { Authorization: authHeader } : {}
    }).then(function(resp) {
      if (!resp || !resp.ok) throw new Error('HTTP ' + (resp ? resp.status : 'ERR'));
      return resp.json();
    }).then(function(data) {
      inFlightSignedAccessFetches.delete(flightKey);
      saveSignedAccessCache(k, data, isShared);
      return data;
    }, function(err) {
      inFlightSignedAccessFetches.delete(flightKey);
      throw err;
    });
    inFlightSignedAccessFetches.set(flightKey, reqPromise);
    return reqPromise;
  }

  window.__cgLoadAndCacheFullImage = function(item, forceRefresh) {
    if (!item || !item._id) {
      return Promise.reject(new Error('Missing file ID'));
    }
    var fileId = String(item._id);
    if (!forceRefresh && window.__cgResolvedMediaCache.has(fileId)) {
      return Promise.resolve(window.__cgResolvedMediaCache.get(fileId));
    }
    if (!forceRefresh && inFlightMediaResolutions.has(fileId)) {
      return inFlightMediaResolutions.get(fileId);
    }

    var fetchFn = typeof origFetch === 'function' ? origFetch : window.fetch;

    function attemptImageResolve(attemptNum) {
      return fetchSignedAccessForId(fileId, item.isShared, Boolean(forceRefresh) || attemptNum > 1).then(function(data) {
        var signedUrl = (data && (data.accessUrl || data.url || (data.file && data.file.url))) || '';
        if (!signedUrl) throw new Error('Empty access URL');
        var fileObj = data && data.file;
        var fName = (fileObj && (fileObj.originalName || fileObj.name)) || item.name || '';
        var fMime = (fileObj && (fileObj.mimeType || fileObj.mimetype)) || item.mimeType || '';
        var isVid = item.isVideo || isVideoMediaInfo(fName, fMime);
        if (isVid) {
          var vidEntry = { fullUrl: signedUrl, isVideo: true, timestamp: Date.now() };
          setResolvedMediaCacheEntry(fileId, vidEntry);
          return vidEntry;
        }

        var nativeImgKey = fileId;

        return fetchSignedMediaResponse(signedUrl, fetchFn, 15000).then(function(mediaResp) {
          var contentType = (mediaResp.headers && mediaResp.headers.get && mediaResp.headers.get('content-type')) || '';
          var isGifOrSvg = /image\/(?:gif|svg)/i.test(contentType) || /\.(gif|svg)(\?|#|$)/i.test(fName);
          return mediaResp.arrayBuffer().then(function(buf) {
            if (!buf || buf.byteLength === 0) {
              throw new Error('Empty image buffer');
            }
            if (isGifOrSvg) {
              var directMime = (contentType && contentType.indexOf('image/') === 0)
                ? contentType.split(';')[0]
                : (fMime && fMime.indexOf('image/') === 0 ? fMime : 'image/gif');
              var directBlob = new Blob([buf], { type: directMime });
              var createDirectUrl = typeof origCreateObjectURL === 'function'
                ? origCreateObjectURL
                : window.URL.createObjectURL;
              var directBlobUrl = createDirectUrl(directBlob);
              blobStore.set(directBlobUrl, directBlob);
              persistentBlobUrls.add(directBlobUrl);
              return verifyDecodedImageUrl(directBlobUrl, 12000).then(function() {
                var gifEntry = { fullUrl: directBlobUrl, isVideo: false, timestamp: Date.now() };
                setResolvedMediaCacheEntry(fileId, gifEntry);
                return gifEntry;
              });
            }

            // Unified native Kotlin ImageDecoder pipeline for ALL raster images (.JPG, .JPEG, .PNG, .WEBP, .BMP, .HEIC, .HEIF)
            return window.__cgDecodeImageBufferToJpegBlobUrl(buf, nativeImgKey, true).then(function(jpegBlobUrl) {
              var cachedEntry = { fullUrl: jpegBlobUrl, isVideo: false, timestamp: Date.now() };
              setResolvedMediaCacheEntry(fileId, cachedEntry);
              return cachedEntry;
            });
          });
        });
      }).catch(function(err) {
        if (attemptNum < 2) {
          return attemptImageResolve(attemptNum + 1);
        }
        throw err;
      });
    }

    var diskFirstPromise = (!forceRefresh && !item.isVideo)
      ? window.__cgGetDiskCachedImageBlobUrl(fileId)
      : Promise.resolve(null);

    var p = diskFirstPromise.then(function(diskBlobUrl) {
      if (diskBlobUrl) {
        var hitEntry = { fullUrl: diskBlobUrl, isVideo: false, timestamp: Date.now() };
        setResolvedMediaCacheEntry(fileId, hitEntry);
        return hitEntry;
      }
      return attemptImageResolve(1);
    }).then(function(res) {
      inFlightMediaResolutions.delete(fileId);
      return res;
    }, function(err) {
      inFlightMediaResolutions.delete(fileId);
      throw err;
    });

    inFlightMediaResolutions.set(fileId, p);
    return p;
  };

  window.__cgResolvePhotoBlobUrl = window.__cgLoadAndCacheFullImage;

  function resolveMediaSlideUrl(item) {
    return window.__cgResolvePhotoBlobUrl(item, false);
  }

  function prefetchUnifiedNeighbors(idx) {
    var items = unifiedLightboxState.mediaItems;
    if (!items || !items.length) return;
    runSlidingWindowPrefetch(items, idx);
  }

  function createIconSvg(pathsD) {
    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('width', '20');
    svg.setAttribute('height', '20');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    for (var i = 0; i < pathsD.length; i++) {
      var p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      p.setAttribute('d', pathsD[i]);
      svg.appendChild(p);
    }
    return svg;
  }

  function appendLoadingPillToPanel(panelEl) {
    if (!panelEl || panelEl.querySelector('.cg-lb-loading-pill')) return null;
    var pill = document.createElement('div');
    pill.className = 'cg-lb-loading-pill';
    var spin = document.createElement('span');
    spin.className = 'cg-lb-spin';
    var txt = document.createElement('span');
    txt.textContent = 'Loading high resolution...';
    pill.appendChild(spin);
    pill.appendChild(txt);
    panelEl.appendChild(pill);
    return pill;
  }

  function appendRetryPillToPanel(panelEl, item, labelText) {
    if (!panelEl || panelEl.querySelector('.cg-lb-retry-pill')) return;
    var retryBtn = document.createElement('button');
    retryBtn.type = 'button';
    retryBtn.className = 'cg-lb-retry-pill';
    retryBtn.textContent = labelText || 'Preview failed • Tap to retry';
    retryBtn.addEventListener('click', function(e) {
      e.stopPropagation();
      if (retryBtn.parentNode) retryBtn.parentNode.removeChild(retryBtn);
      if (item && item._id) {
        renderUnifiedSlidePanel(panelEl, item, true);
      } else {
        var refreshedItems = buildRichMediaItemsFromView();
        var matchIdx = item ? findMatchingMediaIndex(refreshedItems, item.name) : -1;
        if (matchIdx !== -1 && refreshedItems[matchIdx]._id) {
          unifiedLightboxState.mediaItems = refreshedItems;
          syncUnifiedSlidesStage();
        }
      }
    });
    panelEl.appendChild(retryBtn);
  }

  function renderUnifiedSlidePanel(panelEl, item, isActiveSlide) {
    if (!panelEl) return;
    panelEl.innerHTML = '';
    panelEl.removeAttribute('data-item-id');
    panelEl.__cgSlideItem = item || null;
    panelEl.__cgIsActive = Boolean(isActiveSlide);
    panelEl.__cgLoadState = 'idle';
    if (!item) return;

    var renderToken = String(Date.now()) + '_' + Math.random();
    panelEl.__cgRenderToken = renderToken;
    panelEl.setAttribute('data-item-id', item._id || item.name);

    if (item.isVideo) {
      panelEl.__cgLoadState = 'video';
      if (item.thumbnailUrl) {
        var poster = document.createElement('img');
        poster.className = 'cg-lb-img';
        if (item.thumbnailUrl.indexOf('files.cloudguard.site') !== -1) {
          poster.crossOrigin = 'use-credentials';
        }
        poster.alt = item.name;
        poster.src = item.thumbnailUrl;
        panelEl.appendChild(poster);
      } else {
        var vPh = document.createElement('div');
        vPh.className = 'cg-lb-placeholder-icon';
        vPh.textContent = item.name;
        panelEl.appendChild(vPh);
      }

      var playBtn = document.createElement('button');
      playBtn.type = 'button';
      playBtn.className = 'cg-lb-video-play';
      playBtn.setAttribute('aria-label', 'Play video');
      var playSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      playSvg.setAttribute('width', '30');
      playSvg.setAttribute('height', '30');
      playSvg.setAttribute('viewBox', '0 0 24 24');
      playSvg.setAttribute('fill', 'currentColor');
      var poly = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
      poly.setAttribute('points', '6 3 20 12 6 21 6 3');
      playSvg.appendChild(poly);
      playBtn.appendChild(playSvg);
      playBtn.addEventListener('click', function(e) {
        e.stopPropagation();
        var st = unifiedLightboxState;
        var itemsList = (st && st.mediaItems && st.mediaItems.length) ? st.mediaItems : [item];
        var itemIdx = st ? st.currentIndex : 0;
        launchNativeVideoForItem(item, itemsList, itemIdx, 'unified');
      });
      panelEl.appendChild(playBtn);
      return;
    }

    var imgEl = document.createElement('img');
    imgEl.className = 'cg-lb-img';
    imgEl.decoding = 'sync';
    imgEl.alt = item.name || '';
    imgEl.style.opacity = '1';
    clearImgInlineGeometry(imgEl);

    var cachedEntry = item._id ? window.__cgResolvedMediaCache.get(String(item._id)) : null;
    if (cachedEntry && cachedEntry.fullUrl && !cachedEntry.isVideo) {
      imgEl.style.visibility = 'visible';
      if (cachedEntry.fullUrl.indexOf('files.cloudguard.site') !== -1) {
        imgEl.crossOrigin = 'use-credentials';
      }
      imgEl.src = cachedEntry.fullUrl;
      panelEl.appendChild(imgEl);
      panelEl.__cgLoadState = 'loaded';
      if (isActiveSlide) attachLightboxZoom(imgEl);
      return;
    }

    // Strictly ONE <img> per slide: initialize with grid thumbnail (never black), swap only after offscreen decode()
    var baseThumbSrc = item.thumbnailUrl || '';
    if (!baseThumbSrc && item._id && window.__cgRecoveredThumbCache) {
      baseThumbSrc = window.__cgRecoveredThumbCache.get(String(item._id)) || '';
    }
    if (!baseThumbSrc && item.domEl && item.domEl.querySelector) {
      var domThumbEl = item.domEl.querySelector('img');
      if (domThumbEl && domThumbEl.naturalWidth > 0) {
        baseThumbSrc = domThumbEl.currentSrc || domThumbEl.src || '';
      }
    }

    if (baseThumbSrc) {
      if (baseThumbSrc.indexOf('blob:') !== 0 && baseThumbSrc.indexOf('data:') !== 0 &&
          baseThumbSrc.indexOf('files.cloudguard.site') !== -1) {
        imgEl.crossOrigin = 'use-credentials';
      }
      imgEl.style.visibility = 'visible';
      imgEl.src = baseThumbSrc;
    } else {
      imgEl.style.visibility = 'hidden';
      if (item._id) {
        getDiskCachedThumbBlobUrl(item._id).then(function(thumbBlobUrl) {
          if (!thumbBlobUrl || panelEl.__cgRenderToken !== renderToken || !panelEl.isConnected) return;
          if (!imgEl.getAttribute('src')) {
            imgEl.removeAttribute('crossorigin');
            imgEl.src = thumbBlobUrl;
            imgEl.style.visibility = 'visible';
          }
        }).catch(function() {});
      }
    }
    panelEl.appendChild(imgEl);
    if (isActiveSlide) appendLoadingPillToPanel(panelEl);

    if (item._id) {
      panelEl.__cgLoadState = 'loading';
      resolveMediaSlideUrl(item).then(function(res) {
        if (panelEl.__cgRenderToken !== renderToken || !panelEl.isConnected) return;
        if (!res || !res.fullUrl) {
          var missPill = panelEl.querySelector('.cg-lb-loading-pill');
          if (missPill && missPill.parentNode) missPill.parentNode.removeChild(missPill);
          panelEl.__cgLoadState = 'error';
          if (panelEl.__cgIsActive) {
            appendRetryPillToPanel(panelEl, item, 'Preview failed • Tap to retry');
          }
          return;
        }
        return verifyDecodedImageUrl(res.fullUrl, 12000).then(function(readyUrl) {
          if (panelEl.__cgRenderToken !== renderToken || !panelEl.isConnected) return;
          if (imgEl.getAttribute('src') !== readyUrl) {
            if (readyUrl.indexOf('blob:') === 0 || readyUrl.indexOf('data:') === 0 ||
                readyUrl.indexOf('files.cloudguard.site') === -1) {
              imgEl.removeAttribute('crossorigin');
            } else {
              imgEl.crossOrigin = 'use-credentials';
            }
            imgEl.src = readyUrl;
          }
          clearImgInlineGeometry(imgEl);
          imgEl.style.visibility = 'visible';
          imgEl.style.opacity = '1';
          if (imgEl.complete && imgEl.naturalWidth > 0) {
            resetImgZoom(imgEl, false);
          } else {
            imgEl.addEventListener('load', function() {
              if (imgEl.naturalWidth > 0) resetImgZoom(imgEl, false);
            }, { once: true });
          }
          var pNow = panelEl.querySelector('.cg-lb-loading-pill');
          if (pNow && pNow.parentNode) pNow.parentNode.removeChild(pNow);
          panelEl.__cgLoadState = 'loaded';
          if (panelEl.__cgIsActive) attachLightboxZoom(imgEl);
        });
      }).catch(function() {
        if (panelEl.__cgRenderToken !== renderToken || !panelEl.isConnected) return;
        panelEl.__cgLoadState = 'error';
        var curPill = panelEl.querySelector('.cg-lb-loading-pill');
        if (curPill && curPill.parentNode) curPill.parentNode.removeChild(curPill);
        if (imgEl.getAttribute('src')) {
          imgEl.style.visibility = 'visible';
          if (panelEl.__cgIsActive) attachLightboxZoom(imgEl);
        }
        if (panelEl.__cgIsActive && panelEl.__cgRenderToken === renderToken && panelEl.isConnected) {
          appendRetryPillToPanel(panelEl, item, 'Preview failed • Tap to retry');
        }
      });
    } else {
      panelEl.__cgLoadState = 'missing-id';
      var curPill = panelEl.querySelector('.cg-lb-loading-pill');
      if (curPill && curPill.parentNode) curPill.parentNode.removeChild(curPill);
      if (isActiveSlide) {
        if (baseThumbSrc) attachLightboxZoom(imgEl);
        appendRetryPillToPanel(panelEl, item, 'Preview unavailable • Tap to retry');
      }
    }
  }

  function promoteUnifiedSlideToActive(panelEl, item) {
    if (!panelEl) return;
    panelEl.__cgIsActive = true;
    if (item && !item.isVideo && panelEl.__cgLoadState === 'error' && !panelEl.__cgPromotedRetried) {
      panelEl.__cgPromotedRetried = true;
      renderUnifiedSlidePanel(panelEl, item, true);
      return;
    }
    var imgs = panelEl.querySelectorAll('img');
    for (var i = 0; i < imgs.length; i++) {
      imgs[i].style.opacity = '1';
      imgs[i].style.visibility = 'visible';
      imgs[i].style.clip = 'auto';
      imgs[i].style.clipPath = 'none';
      if (imgs[i].complete && imgs[i].naturalWidth > 0) {
        resetImgZoom(imgs[i], false);
      } else {
        (function(im) {
          im.addEventListener('load', function() {
            if (im.naturalWidth > 0) resetImgZoom(im, false);
          }, { once: true });
        })(imgs[i]);
      }
      attachLightboxZoom(imgs[i]);
    }
    if (!item || item.isVideo) return;
    if (panelEl.__cgLoadState === 'loading') {
      appendLoadingPillToPanel(panelEl);
    } else if (panelEl.__cgLoadState === 'error') {
      appendRetryPillToPanel(panelEl, item, 'Preview failed • Tap to retry');
    } else if (panelEl.__cgLoadState === 'missing-id') {
      appendRetryPillToPanel(panelEl, item, 'Preview unavailable • Tap to retry');
    }
  }

  function updateUnifiedLightboxChrome() {
    var st = unifiedLightboxState;
    var item = st.mediaItems[st.currentIndex];
    if (!item || !st.rootEl) return;

    st.titleEl.textContent = item.name || 'Media';
    st.counterEl.textContent = (st.currentIndex + 1) + ' / ' + st.mediaItems.length;

    var sizeText = formatLightboxBytes(item.size);
    var typeLabel = item.isVideo ? 'Video' : (isHeicAssetInfo(item.name, item.mimeType, '') ? 'HEIC' : 'Photo');
    var shareLabel = item.isShared ? 'Shared (View only)' : 'Vault Media';
    st.metaEl.textContent = [typeLabel, sizeText, shareLabel].filter(Boolean).join(' • ');

    if (st.deleteBtnEl) {
      st.deleteBtnEl.style.display = (!item.isShared && item._id) ? 'inline-flex' : 'none';
    }
  }

  function syncUnifiedSlidesStage() {
    var st = unifiedLightboxState;
    if (!st.stageEl || st.slides.length !== 3) return;
    setUnifiedChromeHidden(false);
    st.stageEl.classList.add('cg-stage-rest');
    st.stageEl.style.transition = 'none';
    st.stageEl.style.transform = 'translate3d(0px, 0px, 0px)';
    var slideTranslates = [
      'translate3d(-100vw, 0, 0)',
      'translate3d(0px, 0, 0)',
      'translate3d(100vw, 0, 0)'
    ];
    for (var s = 0; s < 3; s++) {
      var slideEl = st.slides[s];
      slideEl.style.left = '';
      slideEl.style.top = '';
      slideEl.style.transform = slideTranslates[s];
      var targetIdx = st.currentIndex + (s - 1);
      var item = (targetIdx >= 0 && targetIdx < st.mediaItems.length) ? st.mediaItems[targetIdx] : null;
      renderUnifiedSlidePanel(slideEl, item, s === 1);
    }
    updateUnifiedLightboxChrome();
    prefetchUnifiedNeighbors(st.currentIndex);
  }

  window.__cgCloseUnifiedLightbox = function(immediate) {
    var st = unifiedLightboxState;
    setUnifiedChromeHidden(false);
    var root = st.rootEl || document.getElementById('cg-fullscreen-media-lightbox');
    if (root) {
      root.classList.remove('cg-lb-visible');
      if (immediate) {
        if (root.parentNode) root.parentNode.removeChild(root);
      } else {
        setTimeout(function() {
          if (root.parentNode) root.parentNode.removeChild(root);
        }, 170);
      }
    }
    st.rootEl = null;
    st.stageEl = null;
    st.slides = [];
    st.mediaItems = [];
    st.isAnimating = false;
    st.isChromeHidden = false;

    var suppressed = st.suppressedModalEl;
    st.suppressedModalEl = null;
    if (typeof window.__cgPauseIdlePrewarm === 'function') {
      window.__cgPauseIdlePrewarm(600);
    }
    if (suppressed && suppressed.isConnected) {
      var closeBtn = suppressed.querySelector('button[aria-label="Close"], button[title="Close"]');
      if (closeBtn) {
        closeBtn.click();
      } else {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
      }
    }
  };

  function triggerDownloadForUnifiedItem(item) {
    if (!item || !item._id) return;
    var authHeader = getActiveAuthHeader();
    var fetchFn = typeof origFetch === 'function' ? origFetch : window.fetch;
    var opts = { credentials: 'include', headers: authHeader ? { Authorization: authHeader } : {} };

    var urlPromise;
    if (item.isShared) {
      urlPromise = fetchFn.call(window, lastApiOrigin + '/api/shares/file/' + encodeURIComponent(item._id) + '/access?download=true', opts)
        .then(function(r) { return r.json(); })
        .then(function(d) { return d && d.url; });
    } else {
      urlPromise = fetchFn.call(window, lastApiOrigin + '/api/files/' + encodeURIComponent(item._id) + '/download-url', opts)
        .then(function(r) { return r.ok ? r.json() : null; })
        .then(function(d) {
          if (d && (d.downloadUrl || d.url)) return d.downloadUrl || d.url;
          return fetchFn.call(window, lastApiOrigin + '/api/files/' + encodeURIComponent(item._id) + '/access?download=true', opts)
            .then(function(r2) { return r2.json(); })
            .then(function(d2) { return d2 && (d2.downloadUrl || d2.url); });
        });
    }

    urlPromise.then(function(dlUrl) {
      if (!dlUrl) return;
      if (window.CloudGuardDownload) {
        window.CloudGuardDownload.postMessage(JSON.stringify({
          fileName: sanitizeFileName(item.name),
          url: dlUrl,
          authHeader: authHeader,
          mimeType: item.mimeType || ''
        }));
      }
    }).catch(function() {});
  }

  function showUnifiedDeleteConfirm(item) {
    var st = unifiedLightboxState;
    if (!st.rootEl || !item || !item._id || item.isShared) return;
    if (st.rootEl.querySelector('.cg-lb-confirm-backdrop')) return;

    var bd = document.createElement('div');
    bd.className = 'cg-lb-confirm-backdrop';
    var card = document.createElement('div');
    card.className = 'cg-lb-confirm-card';

    var h = document.createElement('div');
    h.style.cssText = 'font-size: 16px; font-weight: 700; margin-bottom: 8px;';
    h.textContent = 'Move to Bin?';

    var p = document.createElement('div');
    p.style.cssText = 'font-size: 13px; color: #a1a1aa; margin-bottom: 18px; word-break: break-word;';
    p.textContent = 'Move "' + item.name + '" to the Bin? Items in the Bin are kept for 30 days.';

    var row = document.createElement('div');
    row.style.cssText = 'display: flex; justify-content: flex-end; gap: 10px;';

    var cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.textContent = 'Cancel';
    cancelBtn.style.cssText = 'padding: 8px 14px; border-radius: 10px; border: 1px solid #3f3f46; background: transparent; color: #e4e4e7; font-size: 13px; font-weight: 600;';
    cancelBtn.onclick = function() {
      if (bd.parentNode) bd.parentNode.removeChild(bd);
    };

    var delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.textContent = 'Move to Bin';
    delBtn.style.cssText = 'padding: 8px 14px; border-radius: 10px; border: none; background: #dc2626; color: #ffffff; font-size: 13px; font-weight: 600;';
    delBtn.onclick = function() {
      delBtn.disabled = true;
      delBtn.textContent = 'Moving...';
      var authHeader = getActiveAuthHeader();
      var fetchFn = typeof origFetch === 'function' ? origFetch : window.fetch;
      fetchFn.call(window, lastApiOrigin + '/api/files/' + encodeURIComponent(item._id), {
        method: 'DELETE',
        credentials: 'include',
        headers: authHeader ? { Authorization: authHeader } : {}
      }).then(function(resp) {
        if (!resp || !resp.ok) throw new Error('Delete failed');
        if (bd.parentNode) bd.parentNode.removeChild(bd);
        var delId = String(item._id);
        window.__cgResolvedMediaCache.delete(delId);
        window.__cgFileRegistry.byId.delete(delId);
        if (window.__cgRecoveredThumbCache) window.__cgRecoveredThumbCache.delete(delId);
        if (Array.isArray(window.__cgPhotosList)) {
          window.__cgPhotosList = window.__cgPhotosList.filter(function(p) { return String(p._id) !== delId; });
        }
        if (Array.isArray(trackedMediaItems)) {
          trackedMediaItems = trackedMediaItems.filter(function(p) { return String(p.id) !== delId; });
        }
        if (item.domEl && item.domEl.isConnected) {
          item.domEl.style.display = 'none';
        }
        st.mediaItems.splice(st.currentIndex, 1);
        window.dispatchEvent(new CustomEvent('cloudguard:files-updated'));
        window.dispatchEvent(new CustomEvent('cloudguard:storage-updated'));
        if (st.mediaItems.length === 0) {
          window.__cgCloseUnifiedLightbox();
        } else {
          if (st.currentIndex >= st.mediaItems.length) {
            st.currentIndex = st.mediaItems.length - 1;
          }
          syncUnifiedSlidesStage();
        }
      }).catch(function() {
        delBtn.disabled = false;
        delBtn.textContent = 'Move to Bin';
      });
    };

    row.appendChild(cancelBtn);
    row.appendChild(delBtn);
    card.appendChild(h);
    card.appendChild(p);
    card.appendChild(row);
    bd.appendChild(card);
    st.rootEl.appendChild(bd);
  }

  function openUnifiedFullscreenLightbox(mediaItems, startIndex, suppressedModal) {
    if (!mediaItems || mediaItems.length === 0 || !document.body) return false;
    if (window.CloudGuardGallery) {
      var serializedItems = [];
      for (var i = 0; i < mediaItems.length; i++) {
        var it = mediaItems[i] || {};
        serializedItems.push({
          id: String(it._id || it.id || ''),
          name: String(it.name || it.originalName || 'Media'),
          isVideo: Boolean(it.isVideo),
          mimeType: String(it.mimeType || ''),
          size: Number(it.size || 0) || 0,
          thumbnailUrl: String(getFreshThumbnailUrl(it) || ''),
          thumbnailExpiresAt: Number(it.thumbnailExpiresAt || 0) || 0,
          accessUrl: String(it.accessUrl || ''),
          isShared: Boolean(it.isShared)
        });
      }
      if (typeof window.__cgPauseIdlePrewarm === 'function') {
        window.__cgPauseIdlePrewarm(800);
      }
      if (suppressedModal && suppressedModal.isConnected) {
        requestAnimationFrame(function() {
          try {
            var closeBtn = suppressedModal.querySelector('button[aria-label="Close preview"], button[aria-label="Close"], button[title="Close"]');
            if (closeBtn) closeBtn.click();
          } catch (err) {}
        });
      }
      window.__cgNativeGalleryOpen = true;
      window.CloudGuardGallery.postMessage(JSON.stringify({
        op: 'openGallery',
        items: serializedItems,
        startIndex: Math.max(0, Math.min(startIndex || 0, serializedItems.length - 1)),
        userAgent: navigator.userAgent || ''
      }));
      return true;
    }
    if (document.getElementById('cg-fullscreen-media-lightbox')) {
      window.__cgCloseUnifiedLightbox(true);
    }

    var st = unifiedLightboxState;
    st.mediaItems = mediaItems;
    st.currentIndex = Math.max(0, Math.min(startIndex, mediaItems.length - 1));
    st.isAnimating = false;
    st.isChromeHidden = false;
    if (st.singleTapTimer) {
      clearTimeout(st.singleTapTimer);
      st.singleTapTimer = null;
    }
    st.suppressedModalEl = suppressedModal || null;

    var root = document.createElement('div');
    root.id = 'cg-fullscreen-media-lightbox';
    root.addEventListener('click', function(e) { e.stopPropagation(); });

    // Top bar
    var topBar = document.createElement('div');
    topBar.className = 'cg-lb-top-bar';

    var leftCluster = document.createElement('div');
    leftCluster.className = 'cg-lb-title-wrap';

    var backBtn = document.createElement('button');
    backBtn.type = 'button';
    backBtn.className = 'cg-lb-btn';
    backBtn.setAttribute('aria-label', 'Close preview');
    backBtn.appendChild(createIconSvg(['M19 12H5', 'M12 19l-7-7 7-7']));
    backBtn.addEventListener('click', function(e) {
      e.stopPropagation();
      window.__cgCloseUnifiedLightbox();
    });

    var titleEl = document.createElement('span');
    titleEl.className = 'cg-lb-title';

    var counterEl = document.createElement('span');
    counterEl.className = 'cg-lb-counter';

    leftCluster.appendChild(backBtn);
    leftCluster.appendChild(titleEl);
    leftCluster.appendChild(counterEl);

    var rightCluster = document.createElement('div');
    rightCluster.style.cssText = 'display: flex; align-items: center; gap: 8px; flex-shrink: 0;';

    var deleteBtn = document.createElement('button');
    deleteBtn.type = 'button';
    deleteBtn.className = 'cg-lb-btn cg-lb-btn-danger';
    deleteBtn.setAttribute('aria-label', 'Delete media');
    deleteBtn.appendChild(createIconSvg(['M3 6h18', 'M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6', 'M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2']));
    deleteBtn.addEventListener('click', function(e) {
      e.stopPropagation();
      showUnifiedDeleteConfirm(st.mediaItems[st.currentIndex]);
    });

    var downloadBtn = document.createElement('button');
    downloadBtn.type = 'button';
    downloadBtn.className = 'cg-lb-btn';
    downloadBtn.setAttribute('aria-label', 'Download media');
    downloadBtn.appendChild(createIconSvg(['M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4', 'M7 10l5 5 5-5', 'M12 15V3']));
    downloadBtn.addEventListener('click', function(e) {
      e.stopPropagation();
      triggerDownloadForUnifiedItem(st.mediaItems[st.currentIndex]);
    });

    rightCluster.appendChild(deleteBtn);
    rightCluster.appendChild(downloadBtn);
    topBar.appendChild(leftCluster);
    topBar.appendChild(rightCluster);

    // 3-panel stage
    var stage = document.createElement('div');
    stage.className = 'cg-lb-stage';
    var slidePrev = document.createElement('div');
    slidePrev.className = 'cg-lb-slide';
    var slideCurr = document.createElement('div');
    slideCurr.className = 'cg-lb-slide';
    var slideNext = document.createElement('div');
    slideNext.className = 'cg-lb-slide';
    stage.appendChild(slidePrev);
    stage.appendChild(slideCurr);
    stage.appendChild(slideNext);

    // Bottom bar
    var bottomBar = document.createElement('div');
    bottomBar.className = 'cg-lb-bottom-bar';
    var metaEl = document.createElement('span');
    metaEl.className = 'cg-lb-meta-pill';
    bottomBar.appendChild(metaEl);

    root.appendChild(topBar);
    root.appendChild(stage);
    root.appendChild(bottomBar);

    st.rootEl = root;
    st.stageEl = stage;
    st.topBarEl = topBar;
    st.bottomBarEl = bottomBar;
    st.titleEl = titleEl;
    st.counterEl = counterEl;
    st.metaEl = metaEl;
    st.downloadBtnEl = downloadBtn;
    st.deleteBtnEl = deleteBtn;
    st.slides = [slidePrev, slideCurr, slideNext];

    // 1:1 Finger-tracking Google Photos swipe controller with 16px gutter & zoom mutual exclusion
    function isZoomed() {
      var currSlide = st.slides[1];
      if (!currSlide) return false;
      var img = currSlide.querySelector('img');
      return Boolean(img && img.__cgZoom && (img.__cgZoom.scale > 1.02 || img.__cgZoom.mode === 'pinch' || img.__cgZoom.wasMultiTouch));
    }

    function resetSlideImgsZoom(panel) {
      if (!panel) return;
      var imgs = panel.querySelectorAll('img');
      for (var i = 0; i < imgs.length; i++) {
        if (imgs[i].__cgZoom) resetImgZoom(imgs[i], false);
      }
    }

    if (!stage.__cgCarouselListenersAttached) {
      stage.__cgCarouselListenersAttached = true;

      // Clean single-tap immersive chrome toggle (230ms delay yields cleanly to double-tap zoom)
      var tapStartX = 0;
      var tapStartY = 0;
      var tapStartAt = 0;
      var tapMaxMove = 0;
      var tapEligible = false;
      var suppressSingleTap = false;
      var lastTapUpAt = 0;
      var lastTapUpX = 0;
      var lastTapUpY = 0;

      stage.addEventListener('touchstart', function(e) {
        if (st.singleTapTimer) {
          clearTimeout(st.singleTapTimer);
          st.singleTapTimer = null;
          suppressSingleTap = true;
        } else {
          suppressSingleTap = false;
        }
        if (!e.touches || e.touches.length !== 1) {
          tapEligible = false;
          return;
        }
        if (e.target && e.target.closest && e.target.closest('button, .cg-lb-top-bar, .cg-lb-bottom-bar, .cg-lb-confirm-backdrop, .cg-lb-retry-pill')) {
          tapEligible = false;
          return;
        }
        var t0 = e.touches[0];
        var now = Date.now();
        if (lastTapUpAt > 0 && (now - lastTapUpAt) < 280 &&
            Math.hypot(t0.clientX - lastTapUpX, t0.clientY - lastTapUpY) <= 32) {
          suppressSingleTap = true;
        }
        tapStartX = t0.clientX;
        tapStartY = t0.clientY;
        tapStartAt = now;
        tapMaxMove = 0;
        tapEligible = !isZoomed() && !st.isAnimating;
      }, { capture: true, passive: true });

      stage.addEventListener('touchmove', function(e) {
        if (!tapEligible || !e.touches || e.touches.length !== 1) {
          tapEligible = false;
          return;
        }
        var d = Math.hypot(e.touches[0].clientX - tapStartX, e.touches[0].clientY - tapStartY);
        if (d > tapMaxMove) tapMaxMove = d;
        if (d >= 10) tapEligible = false;
      }, { capture: true, passive: true });

      stage.addEventListener('touchend', function(e) {
        if (!tapEligible) return;
        if (e.touches && e.touches.length > 0) {
          tapEligible = false;
          return;
        }
        var dtTap = Date.now() - tapStartAt;
        var tapPoint = (e.changedTouches && e.changedTouches[0]) ? e.changedTouches[0] : null;
        var moveEnd = tapPoint ? Math.hypot(tapPoint.clientX - tapStartX, tapPoint.clientY - tapStartY) : tapMaxMove;
        tapEligible = false;

        if (suppressSingleTap || isZoomed() || st.isAnimating) {
          suppressSingleTap = false;
          return;
        }
        if (dtTap < 240 && Math.max(tapMaxMove, moveEnd) < 10) {
          var endNow = Date.now();
          lastTapUpAt = endNow;
          if (tapPoint) {
            lastTapUpX = tapPoint.clientX;
            lastTapUpY = tapPoint.clientY;
          }
          if (st.singleTapTimer) clearTimeout(st.singleTapTimer);
          st.singleTapTimer = setTimeout(function() {
            st.singleTapTimer = null;
            if (!st.rootEl || isZoomed() || st.isAnimating) return;
            setUnifiedChromeHidden(!st.isChromeHidden);
          }, 230);
        }
      }, { capture: true, passive: true });

      stage.addEventListener('touchcancel', function() {
        tapEligible = false;
      }, { capture: true, passive: true });

      window.__cgAttachGooglePhotosSwipe({
        gestureRoot: stage,
        transitionTargetEl: stage,
        slideGapPx: 0,
        isZoomed: isZoomed,
        isBusy: function() { return !st.rootEl; },
        setAnimating: function(v) { st.isAnimating = v; },
        canStart: function(e) {
          return !(e.target && e.target.closest && e.target.closest('button'));
        },
        hasPrev: function() { return st.currentIndex > 0; },
        hasNext: function() { return st.currentIndex < st.mediaItems.length - 1; },
        onDragMove: function(dx) {
          stage.classList.remove('cg-stage-rest');
          stage.style.transition = 'none';
          stage.style.transform = 'translate3d(' + dx.toFixed(1) + 'px, 0, 0)';
        },
        onCancelDrag: function() {
          stage.style.transition = 'none';
          stage.classList.add('cg-stage-rest');
          stage.style.transform = 'translate3d(0px, 0px, 0px)';
          void stage.offsetWidth;
        },
        onAnimateTo: function(targetX, durationMs, easing) {
          stage.classList.remove('cg-stage-rest');
          stage.style.transition = 'transform ' + durationMs + 'ms ' + easing;
          stage.style.transform = 'translate3d(' + targetX + 'px, 0, 0)';
        },
        onCommitSlide: function(step, vw, unlock) {
          if (!st.rootEl) {
            unlock();
            return;
          }
          stage.style.transition = 'none';
          st.currentIndex += step;

          var p0 = st.slides[0];
          var p1 = st.slides[1];
          var p2 = st.slides[2];
          resetSlideImgsZoom(p0);
          resetSlideImgsZoom(p1);
          resetSlideImgsZoom(p2);

          function resetPanelGeom(panel) {
            if (!panel) return;
            panel.style.transition = 'none';
            panel.style.left = '';
            panel.style.top = '';
            panel.style.bottom = '';
            panel.style.width = '';
            panel.style.height = '';
            panel.style.opacity = '1';
            panel.style.visibility = 'visible';
            panel.style.clip = 'auto';
            panel.style.clipPath = 'none';
            var pImgs = panel.querySelectorAll('img');
            for (var x = 0; x < pImgs.length; x++) {
              clearImgInlineGeometry(pImgs[x]);
              pImgs[x].style.opacity = '1';
              pImgs[x].style.clip = 'auto';
              pImgs[x].style.clipPath = 'none';
              pImgs[x].style.contentVisibility = 'visible';
            }
          }
          resetPanelGeom(p0);
          resetPanelGeom(p1);
          resetPanelGeom(p2);

          if (step === 1) {
            st.slides = [p1, p2, p0];
            p1.style.transform = 'translate3d(-100vw, 0, 0)';
            p1.__cgIsActive = false;
            p2.style.transform = 'translate3d(0px, 0, 0)';
            promoteUnifiedSlideToActive(p2, st.mediaItems[st.currentIndex] || null);
            p0.style.transform = 'translate3d(100vw, 0, 0)';
            renderUnifiedSlidePanel(p0, st.mediaItems[st.currentIndex + 1] || null, false);
          } else {
            st.slides = [p2, p0, p1];
            p2.style.transform = 'translate3d(-100vw, 0, 0)';
            renderUnifiedSlidePanel(p2, st.mediaItems[st.currentIndex - 1] || null, false);
            p0.style.transform = 'translate3d(0px, 0, 0)';
            promoteUnifiedSlideToActive(p0, st.mediaItems[st.currentIndex] || null);
            p1.style.transform = 'translate3d(100vw, 0, 0)';
            p1.__cgIsActive = false;
          }

          stage.style.opacity = '1';
          stage.classList.add('cg-stage-rest');
          stage.style.transform = 'translate3d(0px, 0px, 0px)';
          void stage.offsetWidth;
          setUnifiedChromeHidden(false);
          updateUnifiedLightboxChrome();
          prefetchUnifiedNeighbors(st.currentIndex);
          unlock();
        },
        onSnapBackEnd: function() {
          stage.style.transition = 'none';
          stage.classList.add('cg-stage-rest');
          stage.style.transform = 'translate3d(0px, 0px, 0px)';
          void stage.offsetWidth;
        }
      });
    }

    document.body.appendChild(root);
    if (typeof window.__cgPauseIdlePrewarm === 'function') {
      window.__cgPauseIdlePrewarm(600);
    }
    syncUnifiedSlidesStage();
    requestAnimationFrame(function() {
      root.classList.add('cg-lb-visible');
    });
    return true;
  }

  window.__cgTryReplaceReactMediaModal = function(ov) {
    try {
      if (!ov || !ov.querySelector) return false;
      var isPhotosPage = window.location.pathname === '/dashboard/photos';
      if (!isTargetDashboardMediaView() && !isPhotosPage) return false;

      var fileName = '';
      if (isPhotosPage) {
        var isPhotosLightbox = Boolean(
          ov.querySelector('button[aria-label="Close preview"]') &&
          ov.querySelector(':scope > div.max-w-5xl')
        );
        if (!isPhotosLightbox) return false;
        if (!window.CloudGuardGallery && ov.querySelector('video')) return false;
        var pTitle = ov.querySelector('.absolute.top-3 span[title], .absolute.top-3 span.truncate');
        fileName = pTitle ? (pTitle.getAttribute('title') || pTitle.textContent || '').trim() : '';
        if (!fileName) return false;
        var pReg = window.__cgFileRegistry.byName.get(normalizeFileKey(fileName));
        if (!window.CloudGuardGallery && isVideoMediaInfo(fileName, pReg ? pReg.mimeType : '')) {
          return false;
        }
      } else {
        var card = ov.querySelector(':scope > div.w-full.max-w-4xl');
        if (!card) return false;
        var header = card.querySelector(':scope > .border-b.shrink-0');
        var titleSpan = header && header.querySelector('span[title], span.truncate');
        fileName = titleSpan ? (titleSpan.getAttribute('title') || titleSpan.textContent || '').trim() : '';
        if (!fileName || !VIEW_MEDIA_EXT_RE.test(fileName)) return false;
      }

      ov.setAttribute('data-cg-suppressed-modal', '1');
      ov.style.opacity = '0';
      ov.style.pointerEvents = 'none';
      ov.style.visibility = 'hidden';

      var items = buildRichMediaItemsFromView();
      var startIdx = findMatchingMediaIndex(items, fileName);
      if (items.length === 0 || startIdx === -1) {
        var reg = window.__cgFileRegistry.byName.get(normalizeFileKey(fileName));
        items = [{
          _id: reg ? reg._id : '',
          name: fileName,
          mimeType: reg ? reg.mimeType : '',
          size: reg ? reg.size : 0,
          thumbnailUrl: reg ? reg.thumbnailUrl : '',
          isShared: reg ? Boolean(reg.isShared) : isSharedRouteActive(),
          isVideo: isVideoMediaInfo(fileName, reg ? reg.mimeType : '')
        }];
        startIdx = 0;
      }

      // Immediately close React's modal in the background to prevent duplicate WASM/network decoding
      requestAnimationFrame(function() {
        try {
          if (ov && ov.isConnected) {
            var closeBtn = ov.querySelector('button[aria-label="Close preview"], button[aria-label="Close"], button[title="Close"]');
            if (closeBtn) closeBtn.click();
            else window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
          }
        } catch (err) {}
      });

      return openUnifiedFullscreenLightbox(items, startIdx, null);
    } catch (e) {
      return false;
    }
  }

  window.__cgRefreshVideoForRetry = function(reqId, fileId) {
    try {
      var k = String(fileId || '').trim();
      if (!k) {
        if (window.CloudGuardVideoNav) {
          window.CloudGuardVideoNav.postMessage(JSON.stringify({
            op: 'retryFreshUrl',
            requestId: String(reqId || ''),
            fileId: '',
            url: ''
          }));
        }
        return;
      }
      window.__cgResolvedMediaCache.delete(k);
      signedUrlMemCache.delete(k);
      inFlightMediaResolutions.delete(k);
      var reg = window.__cgFileRegistry.byId.get(k);
      var isSharedFlag = reg ? Boolean(reg.isShared) : isSharedRouteActive();
      fetchSignedAccessForId(k, isSharedFlag, true).then(function(data) {
        var freshUrl = (data && (data.accessUrl || data.url || (data.file && data.file.url))) || '';
        if (window.CloudGuardVideoNav) {
          window.CloudGuardVideoNav.postMessage(JSON.stringify({
            op: 'retryFreshUrl',
            requestId: String(reqId || ''),
            fileId: k,
            url: freshUrl,
            userAgent: navigator.userAgent || ''
          }));
        }
      }).catch(function() {
        if (window.CloudGuardVideoNav) {
          window.CloudGuardVideoNav.postMessage(JSON.stringify({
            op: 'retryFreshUrl',
            requestId: String(reqId || ''),
            fileId: k,
            url: ''
          }));
        }
      });
    } catch (e) {}
  };

  // --- Native Gallery Callbacks & Header Top-Bar Download Dropdown Sync ---
  window.__cgNativeGalleryOpen = false;
  window.__cgGalleryClosedFromNative = function() {
    window.__cgNativeGalleryOpen = false;
  };

  window.__cgResolveItemAccessForNative = function(reqId, fileId, isSharedFlag, forceFresh) {
    try {
      var id = String(fileId || '').trim();
      var reqKey = String(reqId || '');
      var authHeader = getActiveAuthHeader();
      if (!id) {
        if (window.CloudGuardGalleryNav) {
          window.CloudGuardGalleryNav.postMessage(JSON.stringify({
            op: 'accessResolved',
            requestId: reqKey,
            fileId: '',
            url: '',
            accessUrl: '',
            downloadUrl: '',
            authHeader: authHeader,
            thumbnailUrl: ''
          }));
        }
        return;
      }
      var reg = window.__cgFileRegistry.byId.get(id);
      var shared = typeof isSharedFlag === 'boolean' ? isSharedFlag : (reg ? Boolean(reg.isShared) : isSharedRouteActive());
      var fetchFn = typeof origFetch === 'function' ? origFetch : window.fetch;
      var fetchOpts = { credentials: 'include', headers: authHeader ? { Authorization: authHeader } : {} };

      function resolveDownloadFallbackUrl() {
        if (shared) {
          return fetchFn.call(window, lastApiOrigin + '/api/shares/file/' + encodeURIComponent(id) + '/access?download=true', fetchOpts)
            .then(function(r) { return r && r.ok ? r.json() : null; })
            .then(function(d) { return (d && (d.downloadUrl || d.url || d.accessUrl)) || ''; })
            .catch(function() { return ''; });
        }
        return fetchFn.call(window, lastApiOrigin + '/api/files/' + encodeURIComponent(id) + '/download-url', fetchOpts)
          .then(function(r) { return r && r.ok ? r.json() : null; })
          .then(function(d) {
            if (d && (d.downloadUrl || d.url)) return d.downloadUrl || d.url;
            return fetchFn.call(window, lastApiOrigin + '/api/files/' + encodeURIComponent(id) + '/access?download=true', fetchOpts)
              .then(function(r2) { return r2 && r2.ok ? r2.json() : null; })
              .then(function(d2) { return (d2 && (d2.downloadUrl || d2.url || d2.accessUrl)) || ''; });
          })
          .catch(function() { return ''; });
      }

      fetchSignedAccessForId(id, shared, Boolean(forceFresh)).then(function(data) {
        var resolvedUrl = (data && (data.accessUrl || data.url || (data.file && data.file.url))) || '';
        var resolvedDlUrl = (data && (data.downloadUrl || '')) || '';
        var resolvedThumb = (data && (data.thumbnailUrl || (data.file && data.file.thumbnailUrl))) || (reg && reg.thumbnailUrl) || '';
        var needsFallback = !resolvedUrl || !/^https?:\/\//i.test(resolvedUrl);
        var dlPromise = needsFallback ? resolveDownloadFallbackUrl() : Promise.resolve(resolvedDlUrl);
        return dlPromise.then(function(fallbackUrl) {
          var finalDownloadUrl = resolvedDlUrl || fallbackUrl || '';
          var finalAccessUrl = (!needsFallback ? resolvedUrl : '') || finalDownloadUrl || resolvedUrl || '';
          if (window.CloudGuardGalleryNav) {
            window.CloudGuardGalleryNav.postMessage(JSON.stringify({
              op: 'accessResolved',
              requestId: reqKey,
              fileId: id,
              url: finalAccessUrl,
              accessUrl: finalAccessUrl,
              downloadUrl: finalDownloadUrl,
              authHeader: authHeader,
              thumbnailUrl: resolvedThumb,
              userAgent: navigator.userAgent || ''
            }));
          }
        });
      }).catch(function() {
        resolveDownloadFallbackUrl().then(function(fallbackUrl) {
          if (window.CloudGuardGalleryNav) {
            window.CloudGuardGalleryNav.postMessage(JSON.stringify({
              op: 'accessResolved',
              requestId: reqKey,
              fileId: id,
              url: fallbackUrl || '',
              accessUrl: fallbackUrl || '',
              downloadUrl: fallbackUrl || '',
              authHeader: authHeader,
              thumbnailUrl: (reg && reg.thumbnailUrl) || '',
              userAgent: navigator.userAgent || ''
            }));
          }
        });
      });
    } catch (e) {}
  };

  window.__cgFetchImageBase64ForNative = function(reqId, fileId, urlListJson, isSharedFlag) {
    try {
      var id = String(fileId || '').trim();
      var reqKey = String(reqId || '');
      var authHeader = getActiveAuthHeader();
      var fetchFn = typeof origFetch === 'function' ? origFetch : window.fetch;
      var candidateUrls = [];
      try {
        var parsed = JSON.parse(String(urlListJson || '[]'));
        if (Array.isArray(parsed)) {
          for (var i = 0; i < parsed.length; i++) {
            var u = String(parsed[i] || '').trim();
            if (u && candidateUrls.indexOf(u) === -1) candidateUrls.push(u);
          }
        }
      } catch (e) {}

      function arrayBufferToBase64(buf) {
        var bytes = new Uint8Array(buf);
        if (!bytes || bytes.length === 0 || bytes.length > 28 * 1024 * 1024) return '';
        var chunks = [];
        var chunkSize = 0x8000;
        for (var i = 0; i < bytes.length; i += chunkSize) {
          chunks.push(String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize)));
        }
        return btoa(chunks.join(''));
      }

      function tryNextUrl(idx) {
        if (idx >= candidateUrls.length) {
          if (window.CloudGuardGalleryNav) {
            window.CloudGuardGalleryNav.postMessage(JSON.stringify({
              op: 'imageBytesResolved',
              requestId: reqKey,
              fileId: id,
              base64: '',
              error: 'All candidate URLs failed'
            }));
          }
          return;
        }
        var targetUrl = candidateUrls[idx];
        var isCg = false;
        try {
          isCg = new URL(targetUrl, window.location.href).hostname.toLowerCase().endsWith('cloudguard.site');
        } catch (err) {}
        var opts = isCg
          ? { credentials: 'include', headers: authHeader ? { Authorization: authHeader } : {} }
          : { credentials: 'omit' };
        fetchFn.call(window, targetUrl, opts).then(function(resp) {
          if (!resp || !resp.ok) throw new Error('HTTP ' + (resp ? resp.status : 'ERR'));
          var ct = String((resp.headers && resp.headers.get && resp.headers.get('content-type')) || '').toLowerCase();
          if (ct.indexOf('text/html') !== -1 || ct.indexOf('application/json') !== -1) {
            throw new Error('Non-image content-type: ' + ct);
          }
          return resp.blob();
        }).then(function(blob) {
          if (!blob || blob.size <= 64) throw new Error('Empty blob');
          var bt = String(blob.type || '').toLowerCase();
          if (bt && bt.indexOf('image/') !== 0 && bt.indexOf('application/octet-stream') !== 0) {
            throw new Error('Invalid image blob type: ' + bt);
          }
          return blob.arrayBuffer();
        }).then(function(buf) {
          var b64 = arrayBufferToBase64(buf);
          if (!b64) throw new Error('Empty or oversized buffer');
          if (window.CloudGuardGalleryNav) {
            window.CloudGuardGalleryNav.postMessage(JSON.stringify({
              op: 'imageBytesResolved',
              requestId: reqKey,
              fileId: id,
              base64: b64,
              url: targetUrl
            }));
          }
        }).catch(function() {
          tryNextUrl(idx + 1);
        });
      }

      if (candidateUrls.length === 0 && id) {
        fetchSignedAccessForId(id, Boolean(isSharedFlag), true).then(function(d) {
          var u = (d && (d.downloadUrl || d.accessUrl || d.url)) || '';
          if (u) candidateUrls.push(u);
          tryNextUrl(0);
        }).catch(function() {
          tryNextUrl(0);
        });
      } else {
        tryNextUrl(0);
      }
    } catch (e) {
      if (window.CloudGuardGalleryNav) {
        window.CloudGuardGalleryNav.postMessage(JSON.stringify({
          op: 'imageBytesResolved',
          requestId: String(reqId || ''),
          fileId: String(fileId || ''),
          base64: '',
          error: String(e && e.message || e)
        }));
      }
    }
  };

  window.__cgResolveDownloadUrlForNative = function(reqId, fileId, isSharedFlag, fallbackName, fallbackMime) {
    try {
      var id = String(fileId || '').trim();
      var reqKey = String(reqId || '');
      var authHeader = getActiveAuthHeader();
      var fetchFn = typeof origFetch === 'function' ? origFetch : window.fetch;
      var opts = { credentials: 'include', headers: authHeader ? { Authorization: authHeader } : {} };
      if (!id) {
        if (window.CloudGuardGalleryNav) {
          window.CloudGuardGalleryNav.postMessage(JSON.stringify({
            op: 'downloadUrlResolved',
            requestId: reqKey,
            fileId: '',
            url: ''
          }));
        }
        return;
      }
      var p;
      if (isSharedFlag) {
        p = fetchFn.call(window, lastApiOrigin + '/api/shares/file/' + encodeURIComponent(id) + '/access?download=true', opts)
          .then(function(r) { return r && r.ok ? r.json() : null; })
          .then(function(d) { return (d && (d.downloadUrl || d.url || d.accessUrl)) || ''; });
      } else {
        p = fetchFn.call(window, lastApiOrigin + '/api/files/' + encodeURIComponent(id) + '/download-url', opts)
          .then(function(r) { return r && r.ok ? r.json() : null; })
          .then(function(d) {
            if (d && (d.downloadUrl || d.url)) return d.downloadUrl || d.url;
            return fetchFn.call(window, lastApiOrigin + '/api/files/' + encodeURIComponent(id) + '/access?download=true', opts)
              .then(function(r2) { return r2 && r2.ok ? r2.json() : null; })
              .then(function(d2) { return (d2 && (d2.downloadUrl || d2.url || d2.accessUrl)) || ''; });
          });
      }
      p.then(function(dlUrl) {
        if (window.CloudGuardGalleryNav) {
          window.CloudGuardGalleryNav.postMessage(JSON.stringify({
            op: 'downloadUrlResolved',
            requestId: reqKey,
            fileId: id,
            url: dlUrl || '',
            authHeader: authHeader || '',
            fileName: sanitizeFileName(fallbackName || 'cloudguard_file'),
            mimeType: String(fallbackMime || '')
          }));
        }
      }).catch(function() {
        if (window.CloudGuardGalleryNav) {
          window.CloudGuardGalleryNav.postMessage(JSON.stringify({
            op: 'downloadUrlResolved',
            requestId: reqKey,
            fileId: id,
            url: ''
          }));
        }
      });
    } catch (e) {}
  };

  window.__cgDeleteFileFromNative = function(reqId, fileId) {
    try {
      var id = String(fileId || '').trim();
      var reqKey = String(reqId || '');
      if (!id) {
        if (window.CloudGuardGalleryNav) {
          window.CloudGuardGalleryNav.postMessage(JSON.stringify({
            op: 'deleteResult',
            requestId: reqKey,
            fileId: '',
            ok: false
          }));
        }
        return;
      }
      var authHeader = getActiveAuthHeader();
      var fetchFn = typeof origFetch === 'function' ? origFetch : window.fetch;
      fetchFn.call(window, lastApiOrigin + '/api/files/' + encodeURIComponent(id), {
        method: 'DELETE',
        credentials: 'include',
        headers: authHeader ? { Authorization: authHeader } : {}
      }).then(function(resp) {
        var ok = Boolean(resp && resp.ok);
        if (ok) {
          window.__cgResolvedMediaCache.delete(id);
          window.__cgFileRegistry.byId.delete(id);
          if (window.__cgRecoveredThumbCache) window.__cgRecoveredThumbCache.delete(id);
          if (Array.isArray(window.__cgPhotosList)) {
            window.__cgPhotosList = window.__cgPhotosList.filter(function(p) { return String(p._id) !== id; });
          }
          if (Array.isArray(trackedMediaItems)) {
            trackedMediaItems = trackedMediaItems.filter(function(p) { return String(p.id) !== id; });
          }
          window.dispatchEvent(new CustomEvent('cloudguard:files-updated'));
          window.dispatchEvent(new CustomEvent('cloudguard:storage-updated'));
        }
        if (window.CloudGuardGalleryNav) {
          window.CloudGuardGalleryNav.postMessage(JSON.stringify({
            op: 'deleteResult',
            requestId: reqKey,
            fileId: id,
            ok: ok
          }));
        }
      }).catch(function() {
        if (window.CloudGuardGalleryNav) {
          window.CloudGuardGalleryNav.postMessage(JSON.stringify({
            op: 'deleteResult',
            requestId: reqKey,
            fileId: id,
            ok: false
          }));
        }
      });
    } catch (e) {}
  };

  (function installHeaderDownloadSync() {
    if (window.__cgHeaderDownloadSyncInstalled) return;
    window.__cgHeaderDownloadSyncInstalled = true;

    var dlState = window.__cgHeaderDownloadsState = window.__cgHeaderDownloadsState || {
      active: {},
      history: [],
      isOpen: false,
      pulseUntil: 0,
      outsideBound: false
    };

    function fmtBytes(bytes) {
      var n = Number(bytes || 0);
      if (!n || n === 0) return '0 B';
      var units = ['B', 'KB', 'MB', 'GB', 'TB'];
      var i = Math.min(Math.floor(Math.log(n) / Math.log(1024)), units.length - 1);
      return parseFloat((n / Math.pow(1024, i)).toFixed(1)) + ' ' + units[i];
    }

    function fmtSpeed(bps) {
      var n = Number(bps || 0);
      if (!n || n <= 0) return '';
      return fmtBytes(n) + '/s';
    }

    function ensureStyleTag() {
      var targetHead = document.head || document.documentElement;
      if (!targetHead || document.getElementById('cg-header-dl-style')) return;
      var s = document.createElement('style');
      s.id = 'cg-header-dl-style';
      s.textContent = [
        '@keyframes cgHdrPulse { 0% { transform: scale(1); } 45% { transform: scale(1.18); } 100% { transform: scale(1); } }',
        '.cg-hdr-dl-pulse { animation: cgHdrPulse 460ms ease-out; }'
      ].join('\n');
      targetHead.appendChild(s);
    }

    function ensureWrapMounted() {
      try {
        ensureStyleTag();
        var themeBtn = document.querySelector('header button[aria-label="Toggle theme"], button[aria-label="Toggle theme"]');
        if (!themeBtn || !themeBtn.parentNode) return null;

        var wrap = document.getElementById('cg-header-download-wrap');
        if (!wrap) {
          wrap = document.createElement('div');
          wrap.id = 'cg-header-download-wrap';
          wrap.className = 'relative inline-block';
          wrap.style.display = 'none';
          wrap.innerHTML = [
            '<button id="cg-hdr-dl-btn" type="button" title="View downloads" aria-label="View downloads" class="relative p-2 rounded-lg bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-blue-600 dark:text-blue-400 transition-colors cursor-pointer">',
            '  <svg id="cg-hdr-dl-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="w-5 h-5">',
            '    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>',
            '    <polyline points="7 10 12 15 17 10"></polyline>',
            '    <line x1="12" y1="15" x2="12" y2="3"></line>',
            '  </svg>',
            '  <span id="cg-hdr-dl-badge" class="hidden"></span>',
            '</button>',
            '<div id="cg-hdr-dl-tray" class="hidden fixed left-3 right-3 top-16 sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-2.5 sm:w-88 md:w-96 p-4 rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 shadow-2xl z-50 select-none max-h-[85vh] flex flex-col">',
            '  <div class="flex items-center justify-between pb-3 border-b border-neutral-100 dark:border-neutral-800 shrink-0">',
            '    <div class="flex items-center gap-2">',
            '      <h3 class="text-xs font-bold uppercase tracking-wider text-neutral-800 dark:text-neutral-200">Downloads</h3>',
            '      <span id="cg-hdr-dl-active-pill" class="hidden px-1.5 py-0.5 text-[10px] font-semibold bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 rounded-full border border-blue-200 dark:border-blue-800/60"></span>',
            '    </div>',
            '    <button id="cg-hdr-dl-close" type="button" class="p-1 rounded-md text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors" title="Close" aria-label="Close">',
            '      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="w-3.5 h-3.5"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>',
            '    </button>',
            '  </div>',
            '  <div id="cg-hdr-dl-body" class="overflow-y-auto overflow-x-hidden flex-1 py-2 divide-y divide-neutral-100 dark:divide-neutral-800/60"></div>',
            '</div>'
          ].join('');

          themeBtn.parentNode.insertBefore(wrap, themeBtn);

          var btn = wrap.querySelector('#cg-hdr-dl-btn');
          var closeBtn = wrap.querySelector('#cg-hdr-dl-close');
          var trayNode = wrap.querySelector('#cg-hdr-dl-tray');
          trayNode.addEventListener('click', function(e) { e.stopPropagation(); });
          btn.addEventListener('click', function(e) {
            e.stopPropagation();
            dlState.isOpen = !dlState.isOpen;
            if (dlState.isOpen) {
              window.dispatchEvent(new CustomEvent('cloudguard:download-tray-opened'));
            }
            renderHeaderDownload();
          });
          closeBtn.addEventListener('click', function(e) {
            e.stopPropagation();
            dlState.isOpen = false;
            renderHeaderDownload();
          });
        } else if (wrap.nextSibling !== themeBtn || wrap.parentNode !== themeBtn.parentNode) {
          themeBtn.parentNode.insertBefore(wrap, themeBtn);
        }

        if (!dlState.outsideBound) {
          dlState.outsideBound = true;
          document.addEventListener('pointerdown', function(ev) {
            if (!dlState.isOpen) return;
            var curWrap = document.getElementById('cg-header-download-wrap');
            if (curWrap && !curWrap.contains(ev.target)) {
              dlState.isOpen = false;
              renderHeaderDownload();
            }
          });
          window.addEventListener('cloudguard:open-download-tray', function() {
            dlState.isOpen = true;
            renderHeaderDownload();
          });
          window.addEventListener('cloudguard:upload-tray-opened', function() {
            if (dlState.isOpen) {
              dlState.isOpen = false;
              renderHeaderDownload();
            }
          });
          window.addEventListener('cloudguard:close-all-trays', function() {
            if (dlState.isOpen) {
              dlState.isOpen = false;
              renderHeaderDownload();
            }
          });
        }
        return wrap;
      } catch (e) {
        return null;
      }
    }

    function escapeHtmlText(str) {
      return String(str || '').replace(/[&<>"']/g, function(ch) {
        return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch];
      });
    }

    function renderHeaderDownload() {
      var wrap = ensureWrapMounted();
      if (!wrap) return;

      var activeList = Object.keys(dlState.active).map(function(k) { return dlState.active[k]; });
      var historyList = dlState.history || [];
      var hasActive = activeList.length > 0;
      var hasHistory = historyList.length > 0;

      if (!hasActive && !hasHistory) {
        wrap.style.display = 'none';
        dlState.isOpen = false;
        return;
      }
      wrap.style.display = 'inline-block';

      var reactDlBtns = document.querySelectorAll('header button[title="View downloads"]:not(#cg-hdr-dl-btn)');
      for (var r = 0; r < reactDlBtns.length; r++) {
        if (reactDlBtns[r].parentNode) {
          reactDlBtns[r].parentNode.style.display = 'none';
        }
      }

      var iconEl = wrap.querySelector('#cg-hdr-dl-icon');
      var badgeEl = wrap.querySelector('#cg-hdr-dl-badge');
      var trayEl = wrap.querySelector('#cg-hdr-dl-tray');
      var activePillEl = wrap.querySelector('#cg-hdr-dl-active-pill');
      var bodyEl = wrap.querySelector('#cg-hdr-dl-body');
      var btnEl = wrap.querySelector('#cg-hdr-dl-btn');

      if (hasActive) {
        iconEl.classList.add('animate-bounce');
        var leadPct = Math.max(0, Math.min(100, Math.round(Number(activeList[0].percent || 0))));
        badgeEl.className = 'absolute -top-1 -right-1 flex h-4 min-w-4 px-1 items-center justify-center rounded-full bg-blue-600 text-[10px] font-bold text-white shadow-sm';
        badgeEl.textContent = activeList.length > 1 ? String(activeList.length) : (leadPct + '%');
        activePillEl.className = 'px-1.5 py-0.5 text-[10px] font-semibold bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 rounded-full border border-blue-200 dark:border-blue-800/60';
        activePillEl.textContent = activeList.length + ' active';
      } else {
        iconEl.classList.remove('animate-bounce');
        badgeEl.className = 'absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-emerald-600 text-[10px] font-bold text-white shadow-sm';
        badgeEl.textContent = '✓';
        activePillEl.className = 'hidden';
      }

      if (Date.now() < dlState.pulseUntil) {
        btnEl.classList.remove('cg-hdr-dl-pulse');
        void btnEl.offsetWidth;
        btnEl.classList.add('cg-hdr-dl-pulse');
      }

      if (dlState.isOpen) {
        trayEl.classList.remove('hidden');
      } else {
        trayEl.classList.add('hidden');
        return;
      }

      var html = '';
      var activeCtrls = window.__cgActiveDownloadControllers = window.__cgActiveDownloadControllers || {};

      window.__cgCancelHeaderDownload = function(id) {
        try {
          var k = String(id || '');
          if (!k) return;
          var ctrl = activeCtrls[k];
          if (ctrl) {
            if (ctrl.pollTimer) clearInterval(ctrl.pollTimer);
            if (ctrl.abortController && typeof ctrl.abortController.abort === 'function') {
              ctrl.abortController.abort();
            }
            delete activeCtrls[k];
          }
          if (window.CloudGuardDownloadCancel) {
            window.CloudGuardDownloadCancel.postMessage(JSON.stringify({
              op: 'cancelDownload',
              id: k,
              nativeDownloadId: ctrl && ctrl.nativeDownloadId ? ctrl.nativeDownloadId : null
            }));
          }
          if (typeof window.__cgNotifyHeaderDownload === 'function') {
            window.__cgNotifyHeaderDownload({ id: k, status: 'cancelled' });
          }
        } catch (e) {}
      };

      if (hasActive) {
        html += '<div class="space-y-3 pb-2">';
        for (var i = 0; i < activeList.length; i++) {
          var dl = activeList[i];
          var pct = Math.max(0, Math.min(100, Math.round(Number(dl.percent || 0))));
          var speedText = fmtSpeed(dl.speedBps || 0);
          var loadedStr = fmtBytes(dl.loaded || 0);
          var totalStr = fmtBytes(dl.total || dl.size || 0);
          var progressSummary = (dl.total && dl.total > 0)
            ? (loadedStr + ' / ' + totalStr + ' (' + pct + '%)')
            : 'Downloading...';

          html += '<div class="p-2.5 rounded-xl bg-neutral-50/80 dark:bg-neutral-800/50 border border-neutral-100 dark:border-neutral-800 transition-all">' +
            '  <div class="flex items-start justify-between gap-2.5 mb-1.5">' +
            '    <div class="min-w-0 flex-1">' +
            '      <p class="text-xs font-semibold text-neutral-900 dark:text-white truncate" title="' + escapeHtmlText(dl.name) + '">' + escapeHtmlText(dl.name) + '</p>' +
            '      <p class="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5 flex items-center gap-1.5">' +
            (speedText ? ('<span class="font-mono text-blue-600 dark:text-blue-400 font-medium">' + escapeHtmlText(speedText) + '</span><span class="opacity-40">•</span>') : '') +
            '        <span>' + escapeHtmlText(progressSummary) + '</span>' +
            '      </p>' +
            '    </div>' +
            '    <button type="button" data-cg-dl-cancel="' + escapeHtmlText(dl.id) + '" class="p-1 rounded-md text-neutral-400 hover:text-rose-500 hover:bg-neutral-200/60 dark:hover:bg-neutral-700/60 transition-colors cursor-pointer shrink-0" title="Cancel download">' +
            '      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="w-4 h-4"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>' +
            '    </button>' +
            '  </div>' +
            '  <div class="w-full bg-neutral-200 dark:bg-neutral-700 rounded-full h-1.5 overflow-hidden">' +
            '    <div class="bg-blue-600 dark:bg-blue-500 h-full transition-all duration-150 rounded-full" style="width: ' + pct + '%"></div>' +
            '  </div>' +
            '</div>';
        }
        html += '</div>';
      }

      if (hasHistory) {
        html += '<div class="pt-2">' +
          '  <div class="flex items-center justify-between py-1 mb-1.5">' +
          '    <span class="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400 uppercase tracking-wider">Recent</span>' +
          '    <button id="cg-hdr-dl-clear" type="button" class="text-[11px] text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 transition-colors cursor-pointer">Clear</button>' +
          '  </div>' +
          '  <div class="space-y-1.5">';
        for (var h = 0; h < historyList.length; h++) {
          var item = historyList[h];
          var isErr = item.status === 'failed';
          var isCancelled = item.status === 'cancelled';
          var statusDotClass = isCancelled
            ? 'bg-neutral-200 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400'
            : (isErr
                ? 'bg-red-100 dark:bg-red-950 text-red-600 dark:text-red-400'
                : 'bg-emerald-100 dark:bg-emerald-950 text-emerald-600 dark:text-emerald-400');
          var statusSymbol = isCancelled || isErr ? '✕' : '✓';
          var rightLabel = isCancelled
            ? 'Cancelled'
            : (isErr ? 'Failed' : (item.size > 0 ? fmtBytes(item.size) : 'Completed'));
          html += '<div class="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-xs hover:bg-neutral-50 dark:hover:bg-neutral-800/40 transition-colors">' +
            '  <div class="flex items-center gap-2 min-w-0 flex-1">' +
            '    <span class="flex h-4 w-4 items-center justify-center rounded-full ' + statusDotClass + ' text-[10px] shrink-0 font-bold">' + statusSymbol + '</span>' +
            '    <span class="truncate text-neutral-700 dark:text-neutral-300 text-[11px]" title="' + escapeHtmlText(item.name) + '">' + escapeHtmlText(item.name) + '</span>' +
            '  </div>' +
            '  <span class="text-[10px] text-neutral-400 dark:text-neutral-500 shrink-0">' + escapeHtmlText(rightLabel) + '</span>' +
            '</div>';
        }
        html += '  </div></div>';
      }

      bodyEl.innerHTML = html;
      var cancelBtns = bodyEl.querySelectorAll('[data-cg-dl-cancel]');
      for (var c = 0; c < cancelBtns.length; c++) {
        cancelBtns[c].addEventListener('click', function(ev) {
          ev.stopPropagation();
          var targetId = this.getAttribute('data-cg-dl-cancel');
          if (targetId && typeof window.__cgCancelHeaderDownload === 'function') {
            window.__cgCancelHeaderDownload(targetId);
          }
          dlState.isOpen = false;
          renderHeaderDownload();
        });
      }
      var clearBtn = bodyEl.querySelector('#cg-hdr-dl-clear');
      if (clearBtn) {
        clearBtn.addEventListener('click', function(e) {
          e.stopPropagation();
          dlState.history = [];
          renderHeaderDownload();
        });
      }
    }

    window.__cgNotifyHeaderDownload = function(payload) {
      try {
        if (!payload || !payload.id) return;
        var id = String(payload.id);
        var status = String(payload.status || 'progress');
        var name = String(payload.name || 'cloudguard_file');
        var size = Number(payload.size || 0) || 0;
        var total = Number(payload.total || size || 0) || 0;
        var loaded = Number(payload.loaded || 0) || 0;
        var pct = Math.max(0, Math.min(100, Number(payload.progress || 0) || 0));
        var incomingSpeed = Number(payload.speedBps || 0) || 0;
        var now = Date.now();

        if (status === 'started') {
          dlState.pulseUntil = now + 500;
          dlState.active[id] = {
            id: id,
            name: name,
            size: size,
            loaded: loaded,
            total: total,
            percent: pct,
            speedBps: incomingSpeed,
            lastBytes: loaded,
            lastTsMs: now
          };
        } else if (status === 'progress' || status === 'downloading' || status === 'active') {
          var prev = dlState.active[id];
          var speedBps = incomingSpeed > 0 ? incomingSpeed : (prev ? (prev.speedBps || 0) : 0);
          var lastBytes = prev ? (prev.lastBytes || 0) : 0;
          var lastTsMs = prev ? (prev.lastTsMs || now) : now;
          var dtMs = now - lastTsMs;
          if (incomingSpeed <= 0 && prev && dtMs >= 250 && loaded >= lastBytes) {
            var inst = (loaded - lastBytes) / (dtMs / 1000.0);
            speedBps = prev.speedBps > 0 ? (0.6 * prev.speedBps + 0.4 * inst) : inst;
            lastBytes = loaded;
            lastTsMs = now;
          } else if (incomingSpeed > 0 && prev) {
            lastBytes = loaded;
            lastTsMs = now;
          }
          dlState.active[id] = {
            id: id,
            name: name,
            size: size,
            loaded: loaded,
            total: total,
            percent: pct,
            speedBps: speedBps,
            lastBytes: lastBytes,
            lastTsMs: lastTsMs
          };
        } else if (status === 'completed' || status === 'failed' || status === 'cancelled') {
          var existingActive = dlState.active[id];
          var fallbackName = name === 'cloudguard_file' && existingActive && existingActive.name ? existingActive.name : name;
          var fallbackSize = (total > 0 ? total : size) || (existingActive && (existingActive.total || existingActive.size)) || 0;
          delete dlState.active[id];
          if (status === 'completed') dlState.pulseUntil = now + 500;
          var nextHist = [
            { id: id, name: fallbackName, size: fallbackSize, status: status, completedAt: now }
          ];
          for (var i = 0; i < dlState.history.length && nextHist.length < 10; i++) {
            if (dlState.history[i].id !== id) nextHist.push(dlState.history[i]);
          }
          dlState.history = nextHist;
        }
        renderHeaderDownload();
      } catch (e) {}
    };

    try {
      var hdrObserver = new MutationObserver(function() {
        var activeCount = Object.keys(dlState.active).length;
        if (activeCount > 0 || (dlState.history && dlState.history.length > 0)) {
          if (!document.getElementById('cg-header-download-wrap')) {
            renderHeaderDownload();
          }
        }
      });
      if (document.body) {
        hdrObserver.observe(document.body, { childList: true, subtree: true });
      }
    } catch (e) {}
  })();

  // --- 3b-ii. Exact 1:1 Mirror of HeaderUploadButton from UploadContext.jsx ---
  (function installHeaderUploadTracker() {
    if (window.__cgHeaderUploadInstalled) return;
    window.__cgHeaderUploadInstalled = true;

    var upState = window.__cgHeaderUploadState = {
      itemsById: Object.create(null),
      order: [],
      isOpen: false,
      outsideBound: false
    };

    function fmtBytes(bytes) {
      var n = Number(bytes || 0);
      if (!n || n <= 0) return '0 B';
      var k = 1024;
      var sizes = ['B', 'KB', 'MB', 'GB'];
      var i = Math.min(Math.floor(Math.log(n) / Math.log(k)), sizes.length - 1);
      return (n / Math.pow(k, i)).toFixed(i === 0 ? 0 : 1) + ' ' + sizes[i];
    }

    function fmtSpeed(bps) {
      var n = Number(bps || 0);
      if (!n || n < 1024) return '';
      if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB/s';
      var mb = n / (1024 * 1024);
      return (mb >= 10 ? mb.toFixed(1) : mb.toFixed(2)) + ' MB/s';
    }

    function fmtEta(seconds) {
      if (typeof seconds !== 'number' || seconds <= 0 || !isFinite(seconds)) {
        return 'Estimating time...';
      }
      var s = Math.round(seconds);
      if (s < 60) return '~' + s + 's left';
      if (s < 3600) {
        var mins = Math.floor(s / 60);
        var remSec = s % 60;
        return remSec > 0 ? ('~' + mins + 'm ' + remSec + 's left') : ('~' + mins + 'm left');
      }
      var hours = Math.floor(s / 3600);
      var remMins = Math.floor((s % 3600) / 60);
      return remMins > 0 ? ('~' + hours + 'h ' + remMins + 'm left') : ('~' + hours + 'h left');
    }

    function escHtml(str) {
      return String(str || '').replace(/[&<>"']/g, function(ch) {
        return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch];
      });
    }

    function isTerminalUploadStatus(st) {
      return st === 'completed' || st === 'clean' || st === 'unverified' ||
        st === 'malicious' || st === 'threat_purged' || st === 'error' ||
        st === 'failed' || st === 'canceled' || st === 'cancelled';
    }

    function ensureUpWrapMounted() {
      try {
        var dlWrap = document.getElementById('cg-header-download-wrap');
        var themeBtn = document.querySelector('header button[aria-label="Toggle theme"], button[aria-label="Toggle theme"]');
        var anchorEl = (dlWrap && dlWrap.parentNode) ? dlWrap : themeBtn;
        if (!anchorEl || !anchorEl.parentNode) return null;

        var wrap = document.getElementById('cg-header-upload-wrap');
        if (!wrap) {
          wrap = document.createElement('div');
          wrap.id = 'cg-header-upload-wrap';
          wrap.className = 'relative inline-block';
          wrap.style.display = 'none';
          wrap.innerHTML = [
            '<button id="cg-hdr-up-btn" type="button" title="View upload queue" class="relative p-2 rounded-lg bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-200 transition-colors cursor-pointer">',
            '  <svg id="cg-hdr-up-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="w-5 h-5">',
            '    <path d="M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242"></path>',
            '    <path d="M12 12v9"></path>',
            '    <path d="m16 16-4-4-4 4"></path>',
            '  </svg>',
            '  <span id="cg-hdr-up-badge" class="hidden"></span>',
            '</button>',
            '<div id="cg-hdr-up-tray" class="hidden fixed left-4 right-4 sm:left-auto sm:right-0 top-16 sm:top-full sm:mt-2.5 w-[calc(100vw-2rem)] sm:w-96 max-h-[75vh] flex flex-col rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-neutral-900 dark:text-white shadow-2xl z-50 select-none overflow-hidden">',
            '  <div class="flex items-center justify-between gap-2 px-4 py-3 border-b border-neutral-100 dark:border-neutral-800 bg-neutral-50/50 dark:bg-neutral-800/40">',
            '    <div class="min-w-0 truncate">',
            '      <span id="cg-hdr-up-title" class="font-semibold text-sm"></span>',
            '      <span id="cg-hdr-up-speed" class="hidden ml-2 text-neutral-500 dark:text-neutral-400 text-xs"></span>',
            '    </div>',
            '    <div class="flex items-center gap-2 shrink-0">',
            '      <button id="cg-hdr-up-action" type="button" class="hidden"></button>',
            '      <button id="cg-hdr-up-close" type="button" title="Close" class="p-1 rounded-md text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 transition-colors cursor-pointer">',
            '        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="w-3.5 h-3.5"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>',
            '      </button>',
            '    </div>',
            '  </div>',
            '  <div id="cg-hdr-up-batch" class="hidden px-4 py-2.5 bg-neutral-50/70 dark:bg-neutral-800/40 border-b border-neutral-100 dark:border-neutral-800"></div>',
            '  <div id="cg-hdr-up-body" class="overflow-y-auto p-2 space-y-1.5 divide-y divide-neutral-100 dark:divide-neutral-800/60 max-h-80"></div>',
            '  <div id="cg-hdr-up-limit-banner" class="hidden px-4 py-2 text-center text-[11px] text-neutral-400 dark:text-neutral-500 border-t border-neutral-100 dark:border-neutral-800 bg-neutral-50/50 dark:bg-neutral-900/50"></div>',
            '</div>'
          ].join('');

          anchorEl.parentNode.insertBefore(wrap, anchorEl);

          wrap.querySelector('#cg-hdr-up-tray').addEventListener('click', function(e) { e.stopPropagation(); });
          wrap.querySelector('#cg-hdr-up-btn').addEventListener('click', function(e) {
            e.stopPropagation();
            upState.isOpen = !upState.isOpen;
            if (upState.isOpen) {
              window.dispatchEvent(new CustomEvent('cloudguard:upload-tray-opened'));
            }
            renderHeaderUpload();
          });
          wrap.querySelector('#cg-hdr-up-close').addEventListener('click', function(e) {
            e.stopPropagation();
            upState.isOpen = false;
            renderHeaderUpload();
          });
          wrap.querySelector('#cg-hdr-up-action').addEventListener('click', function(e) {
            e.stopPropagation();
            var mode = this.getAttribute('data-action-mode');
            if (mode === 'cancel-all') {
              for (var k = 0; k < upState.order.length; k++) {
                var id = upState.order[k];
                var it = upState.itemsById[id];
                if (it && !isTerminalUploadStatus(it.status)) {
                  if (window.CloudGuardUploadCancel) {
                    window.CloudGuardUploadCancel.postMessage(JSON.stringify({ jobId: id }));
                  }
                  it.status = 'canceled';
                }
              }
            } else {
              upState.order = [];
              upState.itemsById = Object.create(null);
            }
            renderHeaderUpload();
          });
        } else if (wrap.nextSibling !== anchorEl || wrap.parentNode !== anchorEl.parentNode) {
          anchorEl.parentNode.insertBefore(wrap, anchorEl);
        }

        if (!upState.outsideBound) {
          upState.outsideBound = true;
          document.addEventListener('pointerdown', function(ev) {
            if (!upState.isOpen) return;
            var curWrap = document.getElementById('cg-header-upload-wrap');
            if (curWrap && !curWrap.contains(ev.target)) {
              upState.isOpen = false;
              renderHeaderUpload();
            }
          });
          window.addEventListener('cloudguard:download-tray-opened', function() {
            if (upState.isOpen) {
              upState.isOpen = false;
              renderHeaderUpload();
            }
          });
          window.addEventListener('cloudguard:close-all-trays', function() {
            if (upState.isOpen) {
              upState.isOpen = false;
              renderHeaderUpload();
            }
          });
        }
        return wrap;
      } catch (e) {
        return null;
      }
    }

    function renderHeaderUpload() {
      var wrap = ensureUpWrapMounted();
      if (!wrap) return;

      var allItems = [];
      for (var i = 0; i < upState.order.length; i++) {
        var item = upState.itemsById[upState.order[i]];
        if (item) allItems.push(item);
      }

      var totalCount = allItems.length;
      if (totalCount === 0) {
        wrap.style.display = 'none';
        upState.isOpen = false;
        return;
      }
      wrap.style.display = 'inline-block';

      var reactUpBtns = document.querySelectorAll('header button[title="View upload queue"]:not(#cg-hdr-up-btn)');
      for (var r = 0; r < reactUpBtns.length; r++) {
        if (reactUpBtns[r].parentNode && !reactUpBtns[r].closest('#cg-header-upload-wrap')) {
          reactUpBtns[r].parentNode.style.display = 'none';
        }
      }

      var totalBytes = 0;
      var uploadedBytes = 0;
      var completedCount = 0;
      var purgedCount = 0;
      var errorCount = 0;
      var activeCount = 0;
      var leadSpeedBps = 0;

      for (var j = 0; j < totalCount; j++) {
        var it = allItems[j];
        var sz = it.total > 0 ? it.total : (it.size || 0);
        totalBytes += sz;
        if (isTerminalUploadStatus(it.status)) {
          uploadedBytes += sz;
          if (it.status === 'completed' || it.status === 'clean' || it.status === 'unverified') {
            completedCount++;
          } else if (it.status === 'malicious' || it.status === 'threat_purged') {
            purgedCount++;
          } else if (it.status !== 'canceled' && it.status !== 'cancelled') {
            errorCount++;
          }
        } else {
          activeCount++;
          uploadedBytes += Math.min(sz, Math.max(0, it.loaded || 0));
          if (!leadSpeedBps && it.speedBps > 0) {
            leadSpeedBps = it.speedBps;
          }
        }
      }

      var finishedCount = completedCount + purgedCount + errorCount;
      var rawPct = totalBytes > 0
        ? (uploadedBytes / totalBytes) * 100
        : (totalCount > 0 ? (finishedCount / totalCount) * 100 : 0);
      var pctDisplay = (rawPct > 0 && rawPct < 10) ? rawPct.toFixed(1) : Math.min(100, Math.round(rawPct));
      var isWorking = activeCount > 0;

      var iconEl = wrap.querySelector('#cg-hdr-up-icon');
      var badgeEl = wrap.querySelector('#cg-hdr-up-badge');
      var trayEl = wrap.querySelector('#cg-hdr-up-tray');
      var titleEl = wrap.querySelector('#cg-hdr-up-title');
      var speedEl = wrap.querySelector('#cg-hdr-up-speed');
      var actionBtnEl = wrap.querySelector('#cg-hdr-up-action');
      var batchEl = wrap.querySelector('#cg-hdr-up-batch');
      var bodyEl = wrap.querySelector('#cg-hdr-up-body');
      var limitEl = wrap.querySelector('#cg-hdr-up-limit-banner');

      if (isWorking) {
        iconEl.setAttribute('class', 'w-5 h-5 animate-pulse text-blue-500');
        badgeEl.className = 'absolute -top-1 -right-1 flex h-4 min-w-4 px-1 items-center justify-center rounded-full bg-blue-600 text-[10px] font-bold text-white shadow-sm';
        badgeEl.textContent = String(activeCount);
      } else {
        iconEl.setAttribute('class', 'w-5 h-5');
        badgeEl.className = 'hidden';
      }

      if (upState.isOpen) {
        trayEl.classList.remove('hidden');
      } else {
        trayEl.classList.add('hidden');
        return;
      }

      if (isWorking) {
        titleEl.textContent = 'Uploading (' + activeCount.toLocaleString() + ' left)';
      } else if (errorCount > 0 && completedCount === 0) {
        titleEl.textContent = errorCount === 1 ? 'Upload Failed' : (errorCount.toLocaleString() + ' Uploads Failed');
      } else if (errorCount > 0 && completedCount > 0) {
        titleEl.textContent = completedCount.toLocaleString() + ' Uploaded, ' + errorCount.toLocaleString() + ' Failed';
      } else {
        titleEl.textContent = 'Uploads Complete';
      }

      var speedStr = fmtSpeed(leadSpeedBps);
      if (isWorking && speedStr) {
        speedEl.textContent = speedStr;
        speedEl.classList.remove('hidden');
      } else {
        speedEl.classList.add('hidden');
      }

      if (isWorking) {
        actionBtnEl.setAttribute('data-action-mode', 'cancel-all');
        actionBtnEl.className = 'px-2.5 py-1 rounded-lg text-[11px] font-semibold text-red-600 dark:text-red-400 bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 transition-colors cursor-pointer';
        actionBtnEl.textContent = 'Cancel all';
      } else {
        actionBtnEl.setAttribute('data-action-mode', 'clear-all');
        actionBtnEl.className = 'text-[11px] font-medium text-neutral-500 hover:text-neutral-700 dark:hover:text-neutral-300 transition-colors cursor-pointer';
        actionBtnEl.textContent = 'Clear all';
      }

      if (totalCount > 1) {
        var remainingBytes = Math.max(0, totalBytes - uploadedBytes);
        var etaText = (isWorking && leadSpeedBps > 1024 && remainingBytes > 0)
          ? fmtEta(remainingBytes / leadSpeedBps)
          : '';
        batchEl.classList.remove('hidden');
        batchEl.innerHTML =
          '<div class="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11px] tabular-nums mb-1.5 font-medium">' +
          '  <span class="text-neutral-700 dark:text-neutral-300">' + finishedCount.toLocaleString() + ' / ' + totalCount.toLocaleString() + ' files (' + pctDisplay + '%)</span>' +
          (etaText ? ('<span class="text-neutral-500 dark:text-neutral-400 font-medium whitespace-nowrap">' + escHtml(etaText) + '</span>') : '') +
          '</div>' +
          '<div class="w-full bg-neutral-200 dark:bg-neutral-700 h-1.5 rounded-full overflow-hidden">' +
          '  <div class="h-full bg-blue-600 dark:bg-blue-500 transition-all duration-200" style="width: ' + Math.min(100, Math.max(0, rawPct)) + '%"></div>' +
          '</div>';
      } else {
        batchEl.classList.add('hidden');
      }

      var MAX_VISIBLE_ROWS = 50;
      var visibleItems = allItems;
      if (allItems.length > MAX_VISIBLE_ROWS) {
        var actArr = [];
        var finArr = [];
        for (var v = 0; v < allItems.length; v++) {
          if (!isTerminalUploadStatus(allItems[v].status)) actArr.push(allItems[v]);
          else finArr.push(allItems[v]);
        }
        if (actArr.length >= MAX_VISIBLE_ROWS) {
          visibleItems = actArr.slice(0, MAX_VISIBLE_ROWS);
        } else {
          var rem = MAX_VISIBLE_ROWS - actArr.length;
          visibleItems = actArr.concat(finArr.slice(-rem));
        }
      }

      var html = '';
      for (var rowIdx = 0; rowIdx < visibleItems.length; rowIdx++) {
        var up = visibleItems[rowIdx];
        var st = String(up.status || 'uploading').toLowerCase();
        var stg = String(up.stage || st).toLowerCase();
        var pct = Math.max(0, Math.min(100, Math.round(Number(up.percent || 0))));
        var itemSz = up.total > 0 ? up.total : (up.size || 0);

        var subLabel;
        if (st === 'completed' || st === 'clean') {
          subLabel = fmtBytes(itemSz) + ' • Safe';
        } else if (st === 'malicious' || st === 'threat_purged') {
          subLabel = fmtBytes(itemSz) + ' • Deleted';
        } else if (st === 'error' || st === 'failed') {
          subLabel = fmtBytes(itemSz) + ' • ' + (up.error || 'Failed');
        } else if (st === 'canceled' || st === 'cancelled') {
          subLabel = fmtBytes(itemSz) + ' • Canceled';
        } else if (stg === 'finalizing' || stg === 'analyzing') {
          subLabel = fmtBytes(itemSz) + ' • Inspecting security';
        } else if (stg === 'preparing' || stg === 'hashing' || stg === 'queued') {
          subLabel = fmtBytes(itemSz) + ' • Preparing';
        } else if (up.loaded > 0) {
          subLabel = fmtBytes(up.loaded) + ' of ' + fmtBytes(itemSz);
        } else {
          subLabel = fmtBytes(itemSz) + ' • Starting...';
        }

        var rightStatusHtml;
        if (st === 'completed' || st === 'clean') {
          rightStatusHtml = 'Done';
        } else if (st === 'malicious' || st === 'threat_purged') {
          rightStatusHtml = 'Deleted';
        } else if (st === 'error' || st === 'failed') {
          rightStatusHtml = '<span class="text-red-500 font-medium">Failed</span>';
        } else if (st === 'canceled' || st === 'cancelled') {
          rightStatusHtml = 'Canceled';
        } else {
          rightStatusHtml = pct + '%';
        }

        var showBar = !isTerminalUploadStatus(st);
        var barColorClass = (stg === 'finalizing' || stg === 'analyzing') ? 'bg-amber-500' : 'bg-blue-600';

        html += '<div class="pt-1.5 first:pt-0">' +
          '  <div class="flex items-start justify-between gap-2 mb-1.5">' +
          '    <div class="flex flex-col min-w-0 flex-1">' +
          '      <span class="font-medium truncate text-neutral-800 dark:text-neutral-200 text-xs" title="' + escHtml(up.name) + '">' + escHtml(up.name) + '</span>' +
          '      <span class="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5 tabular-nums">' + escHtml(subLabel) + '</span>' +
          '    </div>' +
          '    <div class="flex items-center gap-1.5 shrink-0 pt-0.5">' +
          '      <span class="text-[10px] text-neutral-500 dark:text-neutral-400 font-medium tabular-nums">' + rightStatusHtml + '</span>' +
          '      <button type="button" data-cg-up-cancel="' + escHtml(up.id) + '" class="p-0.5 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 rounded transition-colors cursor-pointer">' +
          '        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="w-3.5 h-3.5"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>' +
          '      </button>' +
          '    </div>' +
          '  </div>' +
          (showBar ? (
            '<div class="w-full bg-neutral-200 dark:bg-neutral-800 h-1 rounded-full overflow-hidden mt-1">' +
            '  <div class="h-full transition-all duration-150 ' + barColorClass + '" style="width: ' + pct + '%"></div>' +
            '</div>'
          ) : '') +
          '</div>';
      }

      bodyEl.innerHTML = html;

      if (totalCount > MAX_VISIBLE_ROWS) {
        limitEl.textContent = 'Showing ' + MAX_VISIBLE_ROWS + ' of ' + totalCount.toLocaleString() + ' files • Remaining files processing automatically';
        limitEl.classList.remove('hidden');
      } else {
        limitEl.classList.add('hidden');
      }

      var cancelBtns = bodyEl.querySelectorAll('[data-cg-up-cancel]');
      for (var c = 0; c < cancelBtns.length; c++) {
        cancelBtns[c].addEventListener('click', function(ev) {
          ev.stopPropagation();
          var targetId = this.getAttribute('data-cg-up-cancel');
          if (!targetId) return;
          var existing = upState.itemsById[targetId];
          if (existing && !isTerminalUploadStatus(existing.status)) {
            if (window.CloudGuardUploadCancel) {
              window.CloudGuardUploadCancel.postMessage(JSON.stringify({ jobId: targetId }));
            }
          }
          delete upState.itemsById[targetId];
          var nextOrder = [];
          for (var o = 0; o < upState.order.length; o++) {
            if (upState.order[o] !== targetId) nextOrder.push(upState.order[o]);
          }
          upState.order = nextOrder;
          renderHeaderUpload();
        });
      }
    }

    window.__cgNotifyHeaderUpload = function(payload) {
      try {
        if (!payload || !payload.id) return;
        var id = String(payload.id);
        var status = String(payload.status || 'uploading').toLowerCase();
        var stage = String(payload.stage || status).toLowerCase();
        var name = String(payload.name || 'file');
        var size = Number(payload.size || 0) || 0;
        var total = Number(payload.total || size || 0) || 0;
        var loaded = Number(payload.loaded || 0) || 0;
        var pct = Math.max(0, Math.min(100, Number(payload.progress || 0) || 0));
        var speedBps = Number(payload.speedBps || 0) || 0;
        var errMsg = payload.error ? String(payload.error) : '';
        var isMalicious = Boolean(payload.isMalicious);

        var prev = upState.itemsById[id];
        if (!prev) {
          upState.order.push(id);
        }
        upState.itemsById[id] = {
          id: id,
          name: (name === 'file' && prev && prev.name) ? prev.name : name,
          size: size > 0 ? size : (prev ? prev.size : 0),
          total: total > 0 ? total : (prev ? prev.total : 0),
          loaded: loaded,
          percent: pct,
          speedBps: speedBps,
          status: isMalicious ? 'malicious' : status,
          stage: stage,
          error: errMsg
        };
        renderHeaderUpload();
      } catch (e) {}
    };

    try {
      var upHdrObserver = new MutationObserver(function() {
        if (upState.order.length > 0 && !document.getElementById('cg-header-upload-wrap')) {
          renderHeaderUpload();
        }
      });
      if (document.body) {
        upHdrObserver.observe(document.body, { childList: true, subtree: true });
      }
    } catch (e) {}
  })();

  // --- 3c. Google Photos-Style Long-Press + Drag/Sweep Multi-Selection (#cg-drag-multiselect) ---
  (function installDragMultiSelectController() {
    if (window.__cgDragMultiselectInstalled) return;
    window.__cgDragMultiselectInstalled = true;

    var pending = null;
    var dragSelectActive = false;
    var activeTouchDragged = false;
    var lastScrollAt = 0;
    var activeTouchStartX = 0;
    var activeTouchStartY = 0;
    var anchorIndex = -1;
    var targetState = true;
    var lastHoverIndex = -1;
    var lastTouchX = 0;
    var lastTouchY = 0;
    var suppressClicksUntil = 0;
    var programmaticClick = false;
    var autoScrollRaf = 0;
    var lastAutoScrollTs = 0;
    var cachedCards = [];
    var initialSelectionSet = new Set();
    var assumedStateMap = new Map();

    var HOLD_DURATION_MS = 500;
    var TOUCH_SLOP_PX = 8;
    var SCROLL_ARREST_COOLDOWN_MS = 280;

    var CHECKBOX_SELECTOR = [
      'div[title="Select item"]',
      'div[title="Deselect item"]',
      'div[title="Select file"]',
      'div[title="Deselect file"]',
      'div[title="Select folder"]',
      'div[title="Deselect folder"]',
      'button[aria-label^="Select "]',
      'button[aria-label^="Deselect "]',
      'div.flex.items-center.gap-3 > div.w-5.h-5.rounded'
    ].join(', ');

    function isMultiSelectContextAllowed() {
      try {
        var path = window.location.pathname;
        if (path !== '/dashboard' && path !== '/dashboard/photos') return false;
        if (path === '/dashboard') {
          var sp = new URLSearchParams(window.location.search || '');
          var view = sp.get('view');
          if (view === 'settings' || view === 'bin') return false;
        }
        if (document.getElementById('cg-fullscreen-media-lightbox') || window.__cgNativeGalleryOpen) return false;

        var overlays = document.querySelectorAll('.fixed.inset-0, [role="dialog"]');
        for (var i = 0; i < overlays.length; i++) {
          var cs = window.getComputedStyle(overlays[i]);
          if (cs.display !== 'none' && cs.visibility !== 'hidden' && cs.opacity !== '0') {
            var r = overlays[i].getBoundingClientRect();
            if (r.width > 0 && r.height > 0) return false;
          }
        }

        if (window.innerWidth < 768) {
          var aside = document.querySelector('aside');
          if (aside && aside.classList && aside.classList.contains('translate-x-0') &&
              !aside.classList.contains('-translate-x-full')) {
            return false;
          }
        }
        return true;
      } catch (e) {
        return false;
      }
    }

    function findCheckboxInCard(card) {
      if (!card || typeof card.querySelector !== 'function') return null;
      var cb = card.querySelector(CHECKBOX_SELECTOR);
      if (!cb || (cb.closest && cb.closest('thead'))) return null;
      return cb;
    }

    function findSelectableCardFromTarget(target) {
      if (!target || typeof target.closest !== 'function') return null;
      if (target.closest('.fixed.inset-0, thead, header, nav, [role="menu"], div.fixed.bottom-6.left-1\\/2')) {
        return null;
      }
      var mainEl = document.querySelector('main');
      if (!mainEl) return null;

      var card = target.closest(
        'div.group.relative.aspect-square, ' +
        'div.divide-y > div.flex.items-center.justify-between.p-3, ' +
        'div.group.relative.rounded-xl, ' +
        'tbody tr'
      );
      if (!card || !mainEl.contains(card) || card.closest('.fixed.inset-0')) return null;
      var rect = card.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      if (!findCheckboxInCard(card)) return null;
      return card;
    }

    function isCheckboxSelected(cb) {
      if (!cb) return false;
      var cls = String(cb.className || '');
      if (cls.indexOf('bg-emerald-500') !== -1 || cls.indexOf('bg-emerald-600') !== -1) {
        return true;
      }
      var label = (cb.getAttribute('title') || cb.getAttribute('aria-label') || '').trim();
      return /^deselect/i.test(label);
    }

    function getVisibleSelectableCards() {
      var out = [];
      var mainEl = document.querySelector('main');
      if (!mainEl) return out;
      var isPhotos = window.location.pathname === '/dashboard/photos';
      var sel = isPhotos
        ? 'div.group.relative.aspect-square, div.divide-y > div.flex.items-center.justify-between.p-3'
        : 'div.group.relative.rounded-xl, tbody tr';
      var candidates = mainEl.querySelectorAll(sel);
      for (var i = 0; i < candidates.length; i++) {
        var el = candidates[i];
        if (!el || el.closest('.fixed.inset-0') || el.closest('thead')) continue;
        var rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) continue;
        if (!findCheckboxInCard(el)) continue;
        out.push(el);
      }
      return out;
    }

    function getActiveCardsList(forceRefresh) {
      if (forceRefresh || !cachedCards.length || !cachedCards[0].isConnected) {
        cachedCards = getVisibleSelectableCards();
      }
      return cachedCards;
    }

    function getSelectedCount() {
      var cards = getVisibleSelectableCards();
      var count = 0;
      for (var i = 0; i < cards.length; i++) {
        var cb = findCheckboxInCard(cards[i]);
        if (isCheckboxSelected(cb)) count++;
      }
      if (count > 0) return count;
      var pill = document.querySelector('div.fixed.bottom-6.left-1\\/2');
      if (pill && /\bselected\b/i.test(pill.textContent || '')) {
        return 1;
      }
      return 0;
    }

    function triggerCheckboxToggle(cb) {
      if (!cb) return;
      programmaticClick = true;
      try {
        cb.click();
      } finally {
        programmaticClick = false;
      }
    }

    function applyRangeSelection(hoverIdx, cardsList) {
      var cards = cardsList || getActiveCardsList(false);
      if (!cards.length || anchorIndex < 0 || hoverIdx < 0) return;
      var lo = Math.min(anchorIndex, hoverIdx);
      var hi = Math.max(anchorIndex, hoverIdx);
      for (var i = 0; i < cards.length; i++) {
        var card = cards[i];
        var cb = findCheckboxInCard(card);
        if (!cb) continue;
        if (!assumedStateMap.has(card)) {
          var live = isCheckboxSelected(cb);
          if (live) initialSelectionSet.add(card);
          assumedStateMap.set(card, live);
        }
        var desired = (i >= lo && i <= hi) ? targetState : initialSelectionSet.has(card);
        var current = assumedStateMap.get(card);
        if (current !== desired) {
          triggerCheckboxToggle(cb);
          assumedStateMap.set(card, desired);
        }
      }
      if (typeof window.__cgSyncMultiSelectUi === 'function') {
        setTimeout(window.__cgSyncMultiSelectUi, 0);
      }
    }

    function resolveHoveredCardIndex(x, y, cards) {
      var hit = document.elementFromPoint(x, y);
      var directCard = hit ? findSelectableCardFromTarget(hit) : null;
      if (directCard) {
        var directIdx = cards.indexOf(directCard);
        if (directIdx !== -1) return directIdx;
      }

      var bestIdx = -1;
      var bestMetric = 1e9;
      for (var i = 0; i < cards.length; i++) {
        var r = cards[i].getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;
        if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) {
          return i;
        }
        var dx = Math.max(r.left - x, 0, x - r.right);
        var dy = Math.max(r.top - y, 0, y - r.bottom);
        // Same row fallback (<= 24px horizontally) or across grid gutter / date header (<= 32px vertically)
        if ((dy <= 4 && dx <= 24) || (dx <= 24 && dy <= 32)) {
          var metric = (dy * dy * 2) + (dx * dx);
          if (metric < bestMetric) {
            bestMetric = metric;
            bestIdx = i;
          }
        }
      }
      return bestIdx;
    }

    function updateRangeSelection(x, y, forceRefreshCards) {
      if (!dragSelectActive) return;
      var cards = getActiveCardsList(forceRefreshCards);
      if (!cards.length) return;
      var hoverIdx = resolveHoveredCardIndex(x, y, cards);
      if (hoverIdx !== -1 && hoverIdx !== lastHoverIndex) {
        lastHoverIndex = hoverIdx;
        applyRangeSelection(hoverIdx, cards);
      }
    }

    function findScrollTarget() {
      var mainEl = document.querySelector('main');
      var el = mainEl;
      while (el && el !== document.body && el !== document.documentElement) {
        try {
          var cs = window.getComputedStyle(el);
          if ((cs.overflowY === 'auto' || cs.overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 4) {
            return el;
          }
        } catch (e) {}
        el = el.parentElement;
      }
      return null;
    }

    function getCurrentScrollTop() {
      try {
        var container = findScrollTarget();
        var rootY = window.scrollY || window.pageYOffset ||
          (document.documentElement ? document.documentElement.scrollTop : 0) ||
          (document.body ? document.body.scrollTop : 0) || 0;
        return rootY + (container ? container.scrollTop : 0);
      } catch (e) {
        return 0;
      }
    }

    function markScrollActivity() {
      lastScrollAt = Date.now();
      if (pending) {
        cancelPendingHold();
      }
    }

    window.addEventListener('scroll', markScrollActivity, { capture: true, passive: true });
    document.addEventListener('scroll', markScrollActivity, { capture: true, passive: true });

    function stopAutoScroll() {
      if (autoScrollRaf) {
        cancelAnimationFrame(autoScrollRaf);
        autoScrollRaf = 0;
      }
      lastAutoScrollTs = 0;
    }

    function autoScrollTick(ts) {
      if (!dragSelectActive) {
        stopAutoScroll();
        return;
      }
      var dt = lastAutoScrollTs ? Math.min(40, ts - lastAutoScrollTs) : 16;
      lastAutoScrollTs = ts;

      var vh = window.innerHeight || 640;
      var headerEl = document.querySelector('header');
      var headerBottom = 0;
      if (headerEl) {
        var hRect = headerEl.getBoundingClientRect();
        if (hRect.bottom > 0 && hRect.bottom < vh * 0.35) {
          headerBottom = hRect.bottom;
        }
      }
      var topHotEnd = headerBottom + 80;
      var bottomHotStart = vh - 96;
      var deltaY = 0;

      if (lastTouchY < topHotEnd) {
        var topRatio = Math.max(0, Math.min(1, (topHotEnd - lastTouchY) / 80));
        var topSpeed = 3 + topRatio * 15;
        deltaY = -Math.max(3, Math.round(topSpeed * (dt / 16)));
      } else if (lastTouchY > bottomHotStart) {
        var botRatio = Math.max(0, Math.min(1, (lastTouchY - bottomHotStart) / 96));
        var botSpeed = 3 + botRatio * 15;
        deltaY = Math.max(3, Math.round(botSpeed * (dt / 16)));
      }

      if (deltaY !== 0) {
        var container = findScrollTarget();
        if (container) {
          container.scrollTop += deltaY;
        } else {
          window.scrollBy(0, deltaY);
        }
        updateRangeSelection(lastTouchX, lastTouchY, true);
      }

      autoScrollRaf = requestAnimationFrame(autoScrollTick);
    }

    function cancelPendingHold() {
      if (pending) {
        if (pending.timerId) clearTimeout(pending.timerId);
        pending.invalidated = true;
        pending = null;
      }
    }

    function activateDragSelect() {
      var info = pending;
      pending = null;
      if (!info || info.invalidated || !info.card || !info.card.isConnected || !isMultiSelectContextAllowed()) return;
      if (activeTouchDragged) return;
      if (Date.now() - lastScrollAt < SCROLL_ARREST_COOLDOWN_MS) return;
      if (Math.abs(getCurrentScrollTop() - info.startScrollTop) > 1) return;

      var cards = getActiveCardsList(true);
      var idx = cards.indexOf(info.card);
      if (idx === -1) return;

      dragSelectActive = true;
      anchorIndex = idx;
      lastHoverIndex = idx;
      lastTouchX = info.startX;
      lastTouchY = info.startY;
      initialSelectionSet.clear();
      assumedStateMap.clear();

      for (var i = 0; i < cards.length; i++) {
        var cb = findCheckboxInCard(cards[i]);
        var sel = isCheckboxSelected(cb);
        if (sel) initialSelectionSet.add(cards[i]);
        assumedStateMap.set(cards[i], sel);
      }

      targetState = !initialSelectionSet.has(info.card);
      document.body.classList.add('cg-drag-selecting');
      try {
        if (window.getSelection) {
          var s = window.getSelection();
          if (s && s.removeAllRanges) s.removeAllRanges();
        }
      } catch (e) {}
      try {
        if (navigator.vibrate) navigator.vibrate(15);
      } catch (e) {}

      applyRangeSelection(anchorIndex, cards);
      stopAutoScroll();
      autoScrollRaf = requestAnimationFrame(autoScrollTick);
    }

    function endDragSelect(suppressClick) {
      cancelPendingHold();
      stopAutoScroll();
      if (dragSelectActive) {
        dragSelectActive = false;
        document.body.classList.remove('cg-drag-selecting');
        cachedCards = [];
        initialSelectionSet.clear();
        assumedStateMap.clear();
        anchorIndex = -1;
        lastHoverIndex = -1;
        if (suppressClick) {
          suppressClicksUntil = Date.now() + 450;
        }
      }
    }

    document.addEventListener('touchstart', function(e) {
      try {
        if (dragSelectActive) return;
        cancelPendingHold();
        activeTouchDragged = false;
        if (!e.touches || e.touches.length !== 1) return;
        var touch = e.touches[0];
        activeTouchStartX = touch.clientX;
        activeTouchStartY = touch.clientY;
        lastTouchX = touch.clientX;
        lastTouchY = touch.clientY;

        // Block long-press timer when user touches down to catch/stop an active or momentum scroll
        if (Date.now() - lastScrollAt < SCROLL_ARREST_COOLDOWN_MS) return;
        if (!isMultiSelectContextAllowed()) return;

        var tgt = e.target;
        if (!tgt || !tgt.closest) return;
        if (tgt.closest('button[title="More options"], button[aria-label="More options"], [data-shared-menu-trigger="true"], [role="menu"], a, input, textarea, button, header, nav, button[title="Download"], div.fixed.bottom-6.left-1\\/2')) {
          return;
        }
        var card = findSelectableCardFromTarget(tgt);
        if (!card) return;

        pending = {
          card: card,
          startX: touch.clientX,
          startY: touch.clientY,
          startScrollTop: getCurrentScrollTop(),
          invalidated: false,
          timerId: setTimeout(activateDragSelect, HOLD_DURATION_MS)
        };
      } catch (err) {}
    }, { capture: true, passive: true });

    document.addEventListener('touchmove', function(e) {
      try {
        if (e.touches && e.touches.length > 1) {
          cancelPendingHold();
        } else if (e.touches && e.touches.length === 1 && !dragSelectActive) {
          var mv = e.touches[0];
          lastTouchX = mv.clientX;
          lastTouchY = mv.clientY;
          if (Math.hypot(mv.clientX - activeTouchStartX, mv.clientY - activeTouchStartY) > TOUCH_SLOP_PX) {
            activeTouchDragged = true;
            lastScrollAt = Date.now();
            cancelPendingHold();
          }
        }
        if (pending && (!e.touches || e.touches.length !== 1 ||
            Math.hypot(e.touches[0].clientX - pending.startX, e.touches[0].clientY - pending.startY) > TOUCH_SLOP_PX)) {
          cancelPendingHold();
        }
        if (!dragSelectActive) return;
        if (!e.touches || e.touches.length === 0) {
          endDragSelect(true);
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        lastTouchX = e.touches[0].clientX;
        lastTouchY = e.touches[0].clientY;
        updateRangeSelection(lastTouchX, lastTouchY, false);
      } catch (err) {}
    }, { capture: true, passive: false });

    document.addEventListener('pointermove', function(e) {
      try {
        if (dragSelectActive || e.pointerType === 'mouse') return;
        if (Math.hypot(e.clientX - activeTouchStartX, e.clientY - activeTouchStartY) > TOUCH_SLOP_PX) {
          activeTouchDragged = true;
          lastScrollAt = Date.now();
          cancelPendingHold();
        }
      } catch (err) {}
    }, { capture: true, passive: true });

    document.addEventListener('touchend', function(e) {
      try {
        cancelPendingHold();
        if (!e.touches || e.touches.length === 0) {
          activeTouchDragged = false;
        }
        if (dragSelectActive && (!e.touches || e.touches.length === 0)) {
          e.preventDefault();
          e.stopPropagation();
          endDragSelect(true);
        }
      } catch (err) {}
    }, { capture: true, passive: false });

    document.addEventListener('touchcancel', function() {
      try {
        activeTouchDragged = false;
        endDragSelect(true);
      } catch (err) {}
    }, { capture: true, passive: true });

    document.addEventListener('contextmenu', function(e) {
      try {
        if (dragSelectActive || pending) {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        if (isMultiSelectContextAllowed() && e.target && findSelectableCardFromTarget(e.target)) {
          e.preventDefault();
          e.stopPropagation();
        }
      } catch (err) {}
    }, { capture: true });

    document.addEventListener('click', function(e) {
      try {
        if (programmaticClick) return;
        if (Date.now() < suppressClicksUntil) {
          suppressClicksUntil = 0;
          if (e.target && e.target.closest && e.target.closest('main') && !e.target.closest('div.fixed.bottom-6.left-1\\/2')) {
            e.preventDefault();
            e.stopPropagation();
            return;
          }
        }
        if (!isMultiSelectContextAllowed()) return;
        var tgt = e.target;
        if (!tgt || !tgt.closest) return;
        if (tgt.closest('.fixed.inset-0, [role="dialog"], div.fixed.bottom-6.left-1\\/2, button, a, input, textarea, [data-shared-menu-trigger="true"], [role="menu"]')) {
          return;
        }
        if (tgt.closest('[title^="Select "], [title^="Deselect "], [aria-label^="Select "], [aria-label^="Deselect "], .w-5.h-5, .w-6.h-6')) {
          return;
        }
        if (getSelectedCount() <= 0) return;

        var card = findSelectableCardFromTarget(tgt);
        var cb = card ? findCheckboxInCard(card) : null;
        if (cb) {
          e.preventDefault();
          e.stopPropagation();
          triggerCheckboxToggle(cb);
        }
      } catch (err) {}
    }, true);
  })();

  // Direct 0ms card/row tap capture on My Files & Shared with me (skips folders, buttons, checkboxes, and non-media docs)
  document.addEventListener('click', function(e) {
    try {
      if (!isTargetDashboardMediaView()) return;
      if (document.getElementById('cg-fullscreen-media-lightbox') || window.__cgNativeGalleryOpen) return;
      var tgt = e.target;
      if (!tgt || !tgt.closest) return;
      if (tgt.closest('.fixed.inset-0') ||
          tgt.closest('button, a, input, textarea, [data-shared-menu-trigger="true"], [role="menu"]')) {
        return;
      }
      // Exclude grid card selection checkboxes (<div title="Select file"> / <div class="w-5 h-5">)
      var cb = tgt.closest('.w-5.h-5');
      if (cb) return;

      var cardOrRow = tgt.closest('div.grid div.group.relative.rounded-xl, div.flex-col div.group.relative.rounded-xl, tbody tr');
      if (!cardOrRow || !cardOrRow.closest('main')) return;
      if (cardOrRow.tagName === 'TR') {
        if (!cardOrRow.querySelector('td:first-child .rounded')) return;
      } else if (cardOrRow.querySelector('svg.lucide-folder')) {
        return;
      }

      var titleNode =
        cardOrRow.querySelector('div.min-w-0 span[title]') ||
        cardOrRow.querySelector('div.min-w-0 p[title]') ||
        cardOrRow.querySelector('span.font-medium[title]') ||
        cardOrRow.querySelector('span[title], p[title]');
      var fileName = titleNode ? (titleNode.getAttribute('title') || titleNode.textContent || '').trim() : '';
      if (!fileName || !VIEW_MEDIA_EXT_RE.test(fileName)) return;

      var reg = window.__cgFileRegistry.byName.get(normalizeFileKey(fileName));
      if (!reg || !reg._id || reg.isMalicious) return;

      var items = buildRichMediaItemsFromView();
      var startIdx = findMatchingMediaIndex(items, fileName);
      if (startIdx === -1) return;

      e.preventDefault();
      e.stopPropagation();
      var openedUnified = openUnifiedFullscreenLightbox(items, startIdx, null);
      if (!openedUnified && items[startIdx] && items[startIdx].isVideo) {
        launchNativeVideoForItem(items[startIdx], items, startIdx, 'unified');
      }
    } catch (err) {}
  }, true);

  // Direct Photos grid/list tap interception:
  // - Videos -> immediate solid-black poster backdrop + NativeVideoOverlay
  // - Photos -> unified #cg-fullscreen-media-lightbox (zero React <HeicPreviewImage> VDOM race)
  document.addEventListener('click', function(e) {
    try {
      if (window.location.pathname !== '/dashboard/photos') return;
      if (document.getElementById('cg-fullscreen-media-lightbox') || window.__cgNativeGalleryOpen) return;
      var tgt = e.target;
      if (!tgt || !tgt.closest) return;
      if (tgt.closest('.fixed.inset-0, [role="dialog"], button, a, input, textarea, [role="menu"]')) return;
      if (tgt.closest('[title^="Select "], [title^="Deselect "], .w-6.h-6, .w-5.h-5')) return;
      var mainEl = tgt.closest('main');
      if (!mainEl) return;
      if (document.body.classList.contains('cg-drag-selecting') ||
          mainEl.querySelector('[title^="Deselect "]')) {
        return;
      }

      var tile = tgt.closest('div.group.relative.aspect-square, div.group.relative.rounded-xl, div.divide-y > div');
      if (!tile) return;

      var items = buildRichMediaItemsFromView();
      if (!items || !items.length) {
        var listObjFallback = getActiveVideoMediaList();
        items = listObjFallback.items || [];
      }
      if (!items || !items.length) return;

      var imgEl = tile.querySelector('img:not(.cg-recovered-thumb)');
      var nameSpan = tile.querySelector('span.truncate, span[title], p[title]');
      var fileName = (imgEl && imgEl.getAttribute('alt')) ||
        (nameSpan && (nameSpan.getAttribute('title') || nameSpan.textContent)) ||
        tile.getAttribute('aria-label') || '';
      fileName = String(fileName || '').trim();
      var reg = fileName ? window.__cgFileRegistry.byName.get(normalizeFileKey(fileName)) : null;

      var idx = -1;
      for (var d = 0; d < items.length; d++) {
        if (items[d].domEl === tile) {
          idx = d;
          break;
        }
      }
      if (idx === -1) {
        var allTiles = mainEl.querySelectorAll(
          tile.classList.contains('aspect-square') ? 'div.group.relative.aspect-square' : 'div.divide-y > div'
        );
        var domPos = -1;
        for (var k = 0; k < allTiles.length; k++) {
          if (allTiles[k] === tile) { domPos = k; break; }
        }
        if (domPos !== -1 && domPos < items.length) {
          var posCandidate = items[domPos];
          if (!fileName || normalizeFileKey(posCandidate.name) === normalizeFileKey(fileName)) {
            idx = domPos;
          }
        }
      }
      if (idx === -1 && reg && reg._id) {
        for (var i = 0; i < items.length; i++) {
          if (String(items[i]._id || '') === String(reg._id)) {
            idx = i;
            break;
          }
        }
      }
      if (idx === -1 && fileName) {
        idx = findMatchingMediaIndex(items, fileName);
      }
      if (idx === -1 || !items[idx]) return;

      var chosen = items[idx];
      var isVidTile = Boolean(chosen.isVideo || tile.querySelector('svg.lucide-play'));
      if (window.CloudGuardGallery) {
        e.preventDefault();
        e.stopPropagation();
        openUnifiedFullscreenLightbox(items, idx, null);
        return;
      }
      if (isVidTile) {
        if (window.CloudGuardVideo) {
          launchNativeVideoForItem(chosen, items, idx, 'photos');
        }
        return;
      }

      e.preventDefault();
      e.stopPropagation();
      openUnifiedFullscreenLightbox(items, idx, null);
    } catch (err) {}
  }, true);

  // --- 3d. Missing / Broken Grid & List Thumbnail Recovery (Max 3 Concurrent Native Workers) ---
  window.__cgRecoveredThumbCache = window.__cgRecoveredThumbCache || new Map();
  var thumbRecoveryQueue = [];
  var thumbRecoveryQueuedIds = new Set();
  var thumbRecoveryActiveCount = 0;
  var MAX_THUMB_RECOVERY_CONCURRENCY = 3;
  var thumbRecoveryPending = new Map();
  var thumbRecoverySeq = 0;
  var thumbRecoveryScanTimer = null;

  function findThumbFrameInCard(card) {
    if (!card) return null;
    if (card.tagName === 'TR') {
      return card.querySelector('td:first-child .rounded');
    }
    var frame = card.querySelector(':scope > div.relative.overflow-hidden') ||
      card.querySelector('.aspect-square, .aspect-video, div.h-24, div.h-28, div.h-32, div.rounded-lg.overflow-hidden, div.w-10.h-10');
    if (frame && !frame.closest('[title^="Select "]')) return frame;
    if (card.classList && card.classList.contains('aspect-square')) return card;
    return null;
  }

  function paintRecoveredThumbOnCard(card, fileId, thumbUrl) {
    try {
      if (!card || !card.isConnected || !thumbUrl) return;
      var imgs = card.querySelectorAll('img:not(.cg-recovered-thumb)');
      for (var i = 0; i < imgs.length; i++) {
        var existing = imgs[i];
        if (!existing.complete || existing.naturalWidth === 0 || existing.getAttribute('data-cg-thumb-failed') === '1') {
          existing.removeAttribute('crossorigin');
          existing.src = thumbUrl;
          existing.style.display = 'block';
          existing.style.opacity = '1';
          existing.style.visibility = 'visible';
          existing.setAttribute('data-cg-thumb-ok', '1');
          return;
        }
      }
      var frame = findThumbFrameInCard(card);
      if (!frame) return;
      // Hide gray placeholder icon <div> inside card frame without removing React DOM nodes
      var frameDivs = frame.querySelectorAll(':scope > div');
      for (var d = 0; d < frameDivs.length; d++) {
        var fd = frameDivs[d];
        if (fd.classList && fd.classList.contains('absolute')) continue;
        if (fd.getAttribute('title')) continue;
        if (fd.querySelector('svg')) {
          fd.style.display = 'none';
        }
      }
      var ov = frame.querySelector('img.cg-recovered-thumb');
      if (!ov) {
        if (window.getComputedStyle(frame).position === 'static') {
          frame.style.position = 'relative';
        }
        ov = document.createElement('img');
        ov.className = 'cg-recovered-thumb w-full h-full object-cover';
        ov.alt = '';
        if (fileId) ov.setAttribute('data-cg-thumb-for', String(fileId));
        frame.appendChild(ov);
      }
      if (ov.getAttribute('src') !== thumbUrl) {
        ov.src = thumbUrl;
      }
    } catch (e) {}
  }

  window.__cgReceiveGridThumb = function(requestId, fileId, dataUrl) {
    try {
      var job = thumbRecoveryPending.get(requestId);
      if (!job) return;
      thumbRecoveryPending.delete(requestId);
      if (job.timer) clearTimeout(job.timer);
      var k = String(fileId || job.fileId || '');
      if (k && typeof dataUrl === 'string' && dataUrl.indexOf('data:image/') === 0) {
        if (window.__cgRecoveredThumbCache.size > 200) {
          var firstKey = window.__cgRecoveredThumbCache.keys().next().value;
          if (firstKey !== undefined) window.__cgRecoveredThumbCache.delete(firstKey);
        }
        window.__cgRecoveredThumbCache.set(k, dataUrl);
        if (job.cardEl) {
          paintRecoveredThumbOnCard(job.cardEl, k, dataUrl);
        }
      }
      if (typeof job.onDone === 'function') job.onDone();
    } catch (e) {}
  };

  function drainThumbRecoveryQueue() {
    if (window.__cgFastScrubbing) return;
    while (thumbRecoveryActiveCount < MAX_THUMB_RECOVERY_CONCURRENCY && thumbRecoveryQueue.length > 0) {
      var task = thumbRecoveryQueue.shift();
      if (!task || !task.fileId) continue;
      var fId = String(task.fileId);
      if (window.__cgRecoveredThumbCache.has(fId)) {
        thumbRecoveryQueuedIds.delete(fId);
        paintRecoveredThumbOnCard(task.cardEl, fId, window.__cgRecoveredThumbCache.get(fId));
        continue;
      }
      thumbRecoveryActiveCount++;
      (function(job) {
        var settled = false;
        var finishWorker = function() {
          if (settled) return;
          settled = true;
          thumbRecoveryActiveCount = Math.max(0, thumbRecoveryActiveCount - 1);
          thumbRecoveryQueuedIds.delete(job.fileId);
          drainThumbRecoveryQueue();
        };

        // Step 1: Check Kotlin disk cache getDiskCachedJpeg("thumb_" + fileId) in 0ms with zero network traffic
        getDiskCachedThumbBlobUrl(job.fileId).then(function(diskThumbUrl) {
          if (diskThumbUrl) {
            if (window.__cgRecoveredThumbCache.size > 200) {
              var firstKey = window.__cgRecoveredThumbCache.keys().next().value;
              if (firstKey !== undefined) window.__cgRecoveredThumbCache.delete(firstKey);
            }
            window.__cgRecoveredThumbCache.set(job.fileId, diskThumbUrl);
            if (job.cardEl) {
              paintRecoveredThumbOnCard(job.cardEl, job.fileId, diskThumbUrl);
            }
            finishWorker();
            return;
          }

          // Step 1b: Reuse a fresh backend thumbnailUrl (<= 240s TTL) before falling back to full-res native extraction
          var regEntry = window.__cgFileRegistry.byId.get(job.fileId);
          var knownThumb = getFreshThumbnailUrl(regEntry);
          var existingFailedImg = job.cardEl ? job.cardEl.querySelector('img[data-cg-thumb-failed="1"]') : null;
          var failedThumbUrl = (existingFailedImg && (existingFailedImg.getAttribute('src') || existingFailedImg.src)) || '';
          if (knownThumb && knownThumb !== failedThumbUrl && !job.isVideo) {
            paintRecoveredThumbOnCard(job.cardEl, job.fileId, knownThumb);
            finishWorker();
            return;
          }

          // Step 2: Fetch signed access URL (reusing cached access/thumbnail URLs) and prefer thumbnailUrl if fresh
          return fetchSignedAccessForId(job.fileId, job.isShared, false).then(function(data) {
            var accessThumb = (data && (data.thumbnailUrl || (data.file && data.file.thumbnailUrl))) || '';
            if (accessThumb && accessThumb !== failedThumbUrl && !job.isVideo) {
              paintRecoveredThumbOnCard(job.cardEl, job.fileId, accessThumb);
              finishWorker();
              return;
            }
            if (!window.CloudGuardMediaCache) {
              finishWorker();
              return;
            }
            var signedUrl = (data && (data.accessUrl || data.url || (data.file && data.file.url))) || '';
            if (!signedUrl) {
              finishWorker();
              return;
            }
            var reqId = 'th_' + (++thumbRecoverySeq) + '_' + Date.now();
            var timer = setTimeout(function() {
              if (thumbRecoveryPending.has(reqId)) {
                thumbRecoveryPending.delete(reqId);
                finishWorker();
              }
            }, 25000);
            thumbRecoveryPending.set(reqId, {
              fileId: job.fileId,
              cardEl: job.cardEl,
              timer: timer,
              onDone: finishWorker
            });
            window.CloudGuardMediaCache.postMessage(JSON.stringify({
              op: 'extractThumb',
              requestId: reqId,
              fileId: job.fileId,
              isVideo: Boolean(job.isVideo),
              url: signedUrl,
              isHeic: Boolean(job.isHeic)
            }));
          });
        }).catch(function() {
          finishWorker();
        });
      })(task);
    }
  }

  function extractMediaInfoForCard(card, photosGridList, photosListRows) {
    if (!card || !card.closest || !card.closest('main') || card.closest('.fixed.inset-0')) return null;
    if (card.tagName === 'TR') {
      if (!card.querySelector('td:first-child .rounded')) return null;
    } else if (card.querySelector('svg.lucide-folder')) {
      return null;
    }
    var rawImg = card.querySelector('img:not(.cg-recovered-thumb)');
    var titleNode =
      card.querySelector('div.min-w-0 span[title]') ||
      card.querySelector('div.min-w-0 p[title]') ||
      card.querySelector('span.font-medium[title]') ||
      card.querySelector('span[title], p[title]') ||
      card.querySelector('span.truncate');
    var fileName = (titleNode && (titleNode.getAttribute('title') || titleNode.textContent)) ||
      (rawImg && rawImg.getAttribute('alt')) ||
      card.getAttribute('aria-label') || '';
    fileName = String(fileName || '').trim();

    var reg = fileName ? window.__cgFileRegistry.byName.get(normalizeFileKey(fileName)) : null;

    // Positional array fallback against __cgPhotosList for placeholder cards / duplicate filenames
    if ((!reg || !reg._id) && window.location.pathname === '/dashboard/photos' &&
        Array.isArray(window.__cgPhotosList) && window.__cgPhotosList.length > 0) {
      var listRef = card.classList.contains('aspect-square') ? photosGridList : photosListRows;
      if (listRef && listRef.length === window.__cgPhotosList.length) {
        for (var idx = 0; idx < listRef.length; idx++) {
          if (listRef[idx] === card) {
            var pItem = window.__cgPhotosList[idx];
            if (pItem && pItem._id) {
              reg = window.__cgFileRegistry.byId.get(String(pItem._id)) || pItem;
              if (!fileName) fileName = pItem.originalName || pItem.name || '';
            }
            break;
          }
        }
      }
    }

    if (!reg || !reg._id || reg.isMalicious) return null;
    var resolvedMime = reg.mimeType || '';
    var hasMediaMime = resolvedMime.indexOf('image/') === 0 || resolvedMime.indexOf('video/') === 0;
    if (!hasMediaMime && (!fileName || !VIEW_MEDIA_EXT_RE.test(fileName))) return null;

    return {
      fileId: String(reg._id),
      isVideo: isVideoMediaInfo(reg.name || fileName, resolvedMime),
      isHeic: isHeicAssetInfo(reg.name || fileName, resolvedMime, ''),
      isShared: Boolean(reg.isShared)
    };
  }

  function queueThumbRecoveryForCard(card, photosGridList, photosListRows) {
    var info = extractMediaInfoForCard(card, photosGridList, photosListRows);
    if (!info) return;
    if (window.__cgRecoveredThumbCache.has(info.fileId)) {
      paintRecoveredThumbOnCard(card, info.fileId, window.__cgRecoveredThumbCache.get(info.fileId));
      return;
    }
    if (thumbRecoveryQueuedIds.has(info.fileId)) return;
    thumbRecoveryQueuedIds.add(info.fileId);
    thumbRecoveryQueue.push({
      fileId: info.fileId,
      isVideo: info.isVideo,
      isHeic: info.isHeic,
      isShared: info.isShared,
      cardEl: card
    });
    drainThumbRecoveryQueue();
  }

  var cardMetaWeakMap = new WeakMap();
  var thumbIntersectionObserver = typeof IntersectionObserver === 'function'
    ? new IntersectionObserver(function(entries) {
        if (window.__cgFastScrubbing) return;
        for (var i = 0; i < entries.length; i++) {
          var ent = entries[i];
          if (!ent.isIntersecting) continue;
          thumbIntersectionObserver.unobserve(ent.target);
          queueThumbRecoveryForCard(ent.target);
        }
      }, { rootMargin: '350px' })
    : null;

  function inspectThumbCardNeed(card, photosGridList, photosListRows) {
    try {
      var info = extractMediaInfoForCard(card, photosGridList, photosListRows);
      if (!info) return;
      if (window.__cgRecoveredThumbCache.has(info.fileId)) {
        paintRecoveredThumbOnCard(card, info.fileId, window.__cgRecoveredThumbCache.get(info.fileId));
        return;
      }
      var existingImg = card.querySelector('img:not(.cg-recovered-thumb)');
      if (existingImg) {
        if (!existingImg.__cgThumbErrHooked) {
          existingImg.__cgThumbErrHooked = true;
          existingImg.addEventListener('error', function() {
            existingImg.setAttribute('data-cg-thumb-failed', '1');
            queueThumbRecoveryForCard(card);
          }, { once: true });
        }
        if (!existingImg.complete || existingImg.naturalWidth > 0) {
          return;
        }
        existingImg.setAttribute('data-cg-thumb-failed', '1');
      }
      if (cardMetaWeakMap.get(card) === info.fileId) return;
      cardMetaWeakMap.set(card, info.fileId);
      if (thumbIntersectionObserver) {
        thumbIntersectionObserver.observe(card);
      } else {
        queueThumbRecoveryForCard(card, photosGridList, photosListRows);
      }
    } catch (e) {}
  }

  window.__cgScheduleThumbScan = function() {
    if (thumbRecoveryScanTimer) return;
    thumbRecoveryScanTimer = setTimeout(function() {
      thumbRecoveryScanTimer = null;
      try {
        var p = window.location.pathname;
        if (p !== '/dashboard' && p !== '/dashboard/photos') return;
        var mainEl = document.querySelector('main');
        if (!mainEl) return;
        var photosGridList = mainEl.querySelectorAll('div.group.relative.aspect-square');
        var photosListRows = mainEl.querySelectorAll('div.divide-y > div');
        var cards = mainEl.querySelectorAll('div.group.relative.aspect-square, div.group.relative.rounded-xl, div.divide-y > div, tbody tr');
        for (var i = 0; i < cards.length; i++) {
          inspectThumbCardNeed(cards[i], photosGridList, photosListRows);
        }
      } catch (e) {}
    }, 120);
  };

  document.addEventListener('error', function(e) {
    try {
      var tgt = e && e.target;
      if (!tgt || tgt.tagName !== 'IMG' || tgt.classList.contains('cg-recovered-thumb')) return;
      if (!tgt.closest || !tgt.closest('main')) return;
      var card = tgt.closest('div.group.relative.aspect-square, div.group.relative.rounded-xl, div.divide-y > div, tbody tr');
      if (!card) return;
      tgt.setAttribute('data-cg-thumb-failed', '1');
      queueThumbRecoveryForCard(card);
    } catch (err) {}
  }, true);

  window.__cgScheduleThumbScan();
  if (typeof window.__cgScheduleIdlePrewarm === 'function') {
    window.__cgScheduleIdlePrewarm(300);
  }

  // --- 4. Native Upload Thumbnail Cache & Finalize-Upload Injector ---
  var thumbCache = new Map();
  var fileIdToName = new Map();
  var s3KeyToName = new Map();
  var lastSelectedFileName = null;

  window.__cgReceiveNativeThumb = function(fileName, dataUrl) {
    try {
      if (typeof fileName === 'string' && fileName && typeof dataUrl === 'string' && dataUrl) {
        thumbCache.set(fileName, dataUrl);
      }
    } catch (e) {}
  };

  document.addEventListener('change', function(event) {
    try {
      var target = event && event.target;
      if (!target || target.tagName !== 'INPUT' || target.type !== 'file' || !target.files) {
        return;
      }
      for (var i = 0; i < target.files.length; i++) {
        var f = target.files[i];
        if (!f || !f.name) continue;
        lastSelectedFileName = f.name;
        if (!thumbCache.has(f.name) && window.CloudGuardThumb) {
          window.CloudGuardThumb.postMessage(JSON.stringify({
            fileName: f.name,
            mimeType: f.type || ''
          }));
        }
      }
    } catch (e) {}
  }, true);

  function recordUploadTicket(url, reqBodyRaw, resText) {
    try {
      if (!url || !resText) return;
      var u = String(url);
      if (u.indexOf('/api/files/presigned-url') === -1 && u.indexOf('/api/files/multipart/init') === -1) {
        return;
      }
      var reqObj = typeof reqBodyRaw === 'string' ? JSON.parse(reqBodyRaw) : null;
      var resObj = typeof resText === 'string' ? JSON.parse(resText) : null;
      var fName = reqObj && (reqObj.fileName || reqObj.name || reqObj.filename || reqObj.originalName);
      if (fName && resObj) {
        if (resObj.fileId) fileIdToName.set(String(resObj.fileId), fName);
        if (resObj.s3Key) s3KeyToName.set(String(resObj.s3Key), fName);
      }
    } catch (e) {}
  }

  function injectThumbnailIfMissing(url, rawBody) {
    try {
      if (!url || String(url).indexOf('/api/files/finalize-upload') === -1) {
        return rawBody;
      }
      if (typeof rawBody !== 'string' || !rawBody.trim().startsWith('{')) {
        return rawBody;
      }
      var parsed = JSON.parse(rawBody);
      if (!parsed || parsed.thumbnail) {
        return rawBody;
      }
      var targetName =
        (parsed.fileId && fileIdToName.get(String(parsed.fileId))) ||
        (parsed.s3Key && s3KeyToName.get(String(parsed.s3Key))) ||
        lastSelectedFileName;

      if (targetName && thumbCache.has(targetName)) {
        parsed.thumbnail = thumbCache.get(targetName);
        return JSON.stringify(parsed);
      }
    } catch (e) {}
    return rawBody;
  }

  if (window.XMLHttpRequest && XMLHttpRequest.prototype) {
    var origXhrOpen = XMLHttpRequest.prototype.open;
    var origXhrSend = XMLHttpRequest.prototype.send;
    var origSetRequestHeader = XMLHttpRequest.prototype.setRequestHeader;
    var origXhrAddEventListener = XMLHttpRequest.prototype.addEventListener;

    XMLHttpRequest.prototype.setRequestHeader = function(name, value) {
      try {
        if (String(name).toLowerCase() === 'authorization' && typeof value === 'string' && value.indexOf('Bearer ') === 0) {
          lastAuthHeader = value;
        }
      } catch (e) {}
      return origSetRequestHeader.apply(this, arguments);
    };

    XMLHttpRequest.prototype.open = function(method, url) {
      this.__cgMethod = String(method || 'GET').toUpperCase();
      this.__cgUrl = url;
      recordApiOriginFromUrl(url);
      var openRes = origXhrOpen.apply(this, arguments);
      try {
        var openUrl = String(url || '');
        if (openUrl.indexOf('/api/auth/') !== -1) {
          origSetRequestHeader.call(this, 'X-CloudGuard-Platform', 'android');
        }
      } catch (e) {}
      return openRes;
    };

    XMLHttpRequest.prototype.send = function(body) {
      var xhr = this;
      var targetUrl = String(xhr.__cgUrl || '');
      var updatedBody = injectThumbnailIfMissing(targetUrl, body);
      var trackedReqBody = typeof body === 'string' ? body : null;

      if (targetUrl.indexOf('/api/files/presigned-url') !== -1 ||
          targetUrl.indexOf('/api/files/multipart/init') !== -1) {
        origXhrAddEventListener.call(xhr, 'load', function() {
          if (xhr.status >= 200 && xhr.status < 300) {
            recordUploadTicket(targetUrl, trackedReqBody, xhr.responseText);
          }
        });
      }

      if (targetUrl.indexOf('/api/photos') !== -1 ||
          (targetUrl.indexOf('/api/files') !== -1 && targetUrl.indexOf('/access') === -1 && targetUrl.indexOf('/download') === -1) ||
          (targetUrl.indexOf('/api/shares/') !== -1 && targetUrl.indexOf('/access') === -1)) {
        origXhrAddEventListener.call(xhr, 'load', function() {
          if (xhr.status >= 200 && xhr.status < 300) {
            var bodyPayload = xhr.responseType === 'json' ? xhr.response : xhr.responseText;
            captureMediaListFromResponse(targetUrl, bodyPayload);
          }
        });
      }

      if (xhr.__cgMethod === 'GET' &&
          /\/api\/(?:files|shares\/file)\/[^/?]+\/access/i.test(targetUrl) &&
          targetUrl.indexOf('download=true') === -1) {
        var accessMatch = targetUrl.match(/\/api\/(?:files|shares\/file)\/([^/?]+)\/access/i);
        var cachedXhrSigned = (accessMatch && (!xhr.responseType || xhr.responseType === 'text' || xhr.responseType === 'json'))
          ? getCachedSignedAccess(accessMatch[1])
          : null;
        if (cachedXhrSigned && cachedXhrSigned.rawPayload) {
          var cachedJsonStr = JSON.stringify(cachedXhrSigned.rawPayload);
          setTimeout(function() {
            try {
              var respObj = xhr.responseType === 'json' ? cachedSignedObj(cachedXhrSigned.rawPayload) : cachedJsonStr;
              Object.defineProperty(xhr, 'readyState', { configurable: true, get: function() { return 4; } });
              Object.defineProperty(xhr, 'status', { configurable: true, get: function() { return 200; } });
              Object.defineProperty(xhr, 'statusText', { configurable: true, get: function() { return 'OK'; } });
              Object.defineProperty(xhr, 'responseURL', { configurable: true, get: function() { return targetUrl; } });
              Object.defineProperty(xhr, 'response', { configurable: true, get: function() { return respObj; } });
              Object.defineProperty(xhr, 'responseText', { configurable: true, get: function() { return cachedJsonStr; } });
              xhr.getAllResponseHeaders = function() { return 'content-type: application/json\r\n'; };
              xhr.getResponseHeader = function(name) {
                return String(name || '').toLowerCase() === 'content-type' ? 'application/json' : null;
              };
              if (typeof xhr.onreadystatechange === 'function') xhr.onreadystatechange();
              xhr.dispatchEvent(new Event('readystatechange'));
              if (typeof xhr.onload === 'function') xhr.onload();
              xhr.dispatchEvent(new ProgressEvent('load'));
              if (typeof xhr.onloadend === 'function') xhr.onloadend();
              xhr.dispatchEvent(new ProgressEvent('loadend'));
              handleAccessPayloadObserved(targetUrl, cachedJsonStr);
            } catch (err) {}
          }, 0);
          return;
        }
        origXhrAddEventListener.call(xhr, 'load', function() {
          if (xhr.status >= 200 && xhr.status < 300) {
            handleAccessPayloadObserved(targetUrl, xhr.responseText);
          }
        });
      }

      if (updatedBody !== body) {
        return origXhrSend.call(xhr, updatedBody);
      }
      return origXhrSend.apply(this, arguments);
    };
  }

  function cachedSignedObj(obj) {
    return obj;
  }

  if (window.fetch) {
    var origFetch = window.fetch;
    window.fetch = function(input, init) {
      var reqUrl = typeof input === 'string' ? input : (input && input.url) || '';
      var reqMethod = ((init && init.method) || (input && input.method) || 'GET').toUpperCase();
      var nextInit = init;
      var trackedReqBody = init && typeof init.body === 'string' ? init.body : null;
      recordApiOriginFromUrl(reqUrl);

      if (reqMethod === 'GET' &&
          /\/api\/(?:files|shares\/file)\/[^/?]+\/access/i.test(reqUrl) &&
          reqUrl.indexOf('download=true') === -1) {
        var fetchMatch = reqUrl.match(/\/api\/(?:files|shares\/file)\/([^/?]+)\/access/i);
        var cachedFetchSigned = fetchMatch ? getCachedSignedAccess(fetchMatch[1]) : null;
        if (cachedFetchSigned && cachedFetchSigned.rawPayload) {
          var hitJson = JSON.stringify(cachedFetchSigned.rawPayload);
          handleAccessPayloadObserved(reqUrl, hitJson);
          return Promise.resolve(new Response(hitJson, {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
          }));
        }
      }

      if (reqMethod === 'GET' && reqUrl && signedUrlToFileIdMap.has(reqUrl)) {
        var hitFileId = signedUrlToFileIdMap.get(reqUrl);
        var cachedMediaHit = hitFileId ? window.__cgResolvedMediaCache.get(String(hitFileId)) : null;
        if (cachedMediaHit && !cachedMediaHit.isVideo && cachedMediaHit.fullUrl &&
            cachedMediaHit.fullUrl.indexOf('blob:') === 0 && blobStore.has(cachedMediaHit.fullUrl)) {
          var cachedBlob = blobStore.get(cachedMediaHit.fullUrl);
          return Promise.resolve(new Response(cachedBlob, {
            status: 200,
            headers: { 'Content-Type': cachedBlob.type || 'image/jpeg' }
          }));
        }
        var recHit = hitFileId ? getCachedSignedAccess(hitFileId) : null;
        var regHit = hitFileId ? window.__cgFileRegistry.byId.get(String(hitFileId)) : null;
        var isVidHit = Boolean((recHit && recHit.isVideo) || (regHit && isVideoMediaInfo(regHit.name, regHit.mimeType)));
        if (hitFileId && !isVidHit && typeof window.__cgGetDiskCachedImageBlobUrl === 'function') {
          var selfWin = this;
          var fetchIn = input;
          var fetchOpt = nextInit;
          return window.__cgGetDiskCachedImageBlobUrl(String(hitFileId)).then(function(diskBlobUrl) {
            if (diskBlobUrl && blobStore.has(diskBlobUrl)) {
              var diskBlob = blobStore.get(diskBlobUrl);
              return new Response(diskBlob, {
                status: 200,
                headers: { 'Content-Type': diskBlob.type || 'image/jpeg' }
              });
            }
            return origFetch.call(selfWin, fetchIn, fetchOpt);
          });
        }
      }

      try {
        if (init && init.headers) {
          var authVal = typeof init.headers.get === 'function'
            ? init.headers.get('Authorization')
            : (init.headers.Authorization || init.headers.authorization);
          if (typeof authVal === 'string' && authVal.indexOf('Bearer ') === 0) {
            lastAuthHeader = authVal;
          }
        }
      } catch (e) {}

      if (init && typeof init.body === 'string') {
        var patchedBody = injectThumbnailIfMissing(reqUrl, init.body);
        if (patchedBody !== init.body) {
          nextInit = Object.assign({}, init, { body: patchedBody });
        }
      }

      if (reqMethod === 'GET' && reqUrl && reqUrl.indexOf('files.cloudguard.site') !== -1) {
        nextInit = Object.assign({}, nextInit || {}, { cache: 'no-store' });
      }

      if (reqUrl && reqUrl.indexOf('/api/auth/') !== -1) {
        try {
          var nextHeaders = new Headers((nextInit && nextInit.headers) || (input && typeof input !== 'string' ? input.headers : undefined) || undefined);
          nextHeaders.set('X-CloudGuard-Platform', 'android');
          nextInit = Object.assign({}, nextInit || {}, { headers: nextHeaders });
        } catch (e) {}
      }

      return origFetch.call(this, input, nextInit).then(function(response) {
        try {
          if (response && response.ok &&
              (reqUrl.indexOf('/api/files/presigned-url') !== -1 ||
               reqUrl.indexOf('/api/files/multipart/init') !== -1)) {
            response.clone().text().then(function(txt) {
              recordUploadTicket(reqUrl, trackedReqBody, txt);
            }).catch(function() {});
          }

          if (response && response.ok &&
              (reqUrl.indexOf('/api/photos') !== -1 ||
               (reqUrl.indexOf('/api/files') !== -1 && reqUrl.indexOf('/access') === -1 && reqUrl.indexOf('/download') === -1) ||
               (reqUrl.indexOf('/api/shares/') !== -1 && reqUrl.indexOf('/access') === -1))) {
            response.clone().text().then(function(txt) {
              captureMediaListFromResponse(reqUrl, txt);
            }).catch(function() {});
          }

          if (response && response.ok && reqMethod === 'GET' &&
              /\/api\/(?:files|shares\/file)\/[^/?]+\/access/i.test(reqUrl) &&
              reqUrl.indexOf('download=true') === -1) {
            response.clone().text().then(function(txt) {
              handleAccessPayloadObserved(reqUrl, txt);
            }).catch(function() {});
          }
        } catch (e) {}
        return response;
      });
    };
  }

  // --- 5. Blob, Attachment Download & Invoice/Target-Blank Bridge ---
  var handledAnchors = new WeakSet();

  if (window.URL && typeof window.URL.createObjectURL === 'function') {
    var origCreateObjectURL = window.URL.createObjectURL.bind(window.URL);
    window.URL.createObjectURL = function(obj) {
      var url = origCreateObjectURL(obj);
      if (obj instanceof Blob) {
        blobStore.set(url, obj);
      }
      return url;
    };
  }

  if (window.URL && typeof window.URL.revokeObjectURL === 'function') {
    var origRevokeObjectURL = window.URL.revokeObjectURL.bind(window.URL);
    window.URL.revokeObjectURL = function(url) {
      if (persistentBlobUrls.has(url)) {
        return;
      }
      setTimeout(function() {
        if (persistentBlobUrls.has(url)) return;
        blobStore.delete(url);
        origRevokeObjectURL(url);
      }, 30000);
    };
  }

  function sanitizeFileName(name) {
    var cleaned = (name || '').trim();
    return cleaned || 'cloudguard_download';
  }

  function extractFileNameFromUrl(rawUrl) {
    try {
      var parsed = new URL(rawUrl, window.location.href);
      if (parsed.pathname.indexOf('/api/payments/invoice/') !== -1) {
        var invSegs = parsed.pathname.split('/').filter(Boolean);
        var orderId = invSegs.length > 0 ? invSegs[invSegs.length - 1] : 'receipt';
        return 'CloudGuard_Invoice_' + orderId + '.pdf';
      }
      var disp = parsed.searchParams.get('response-content-disposition') || '';
      var utfMatch = disp.match(/filename\*=UTF-8''([^;]+)/i);
      if (utfMatch && utfMatch[1]) {
        return decodeURIComponent(utfMatch[1]);
      }
      var asciiMatch = disp.match(/filename="?([^";]+)"?/i);
      if (asciiMatch && asciiMatch[1]) {
        return asciiMatch[1];
      }
      var pathParts = parsed.pathname.split('/').filter(Boolean);
      if (pathParts.length > 0) {
        return decodeURIComponent(pathParts[pathParts.length - 1]);
      }
    } catch (e) {}
    return 'cloudguard_download';
  }

  function forwardBlob(blobUrl, fileName) {
    var storedBlob = blobStore.get(blobUrl);
    var blobPromise = storedBlob
      ? Promise.resolve(storedBlob)
      : fetch(blobUrl).then(function(res) { return res.blob(); });

    blobPromise.then(function(blob) {
      var reader = new FileReader();
      reader.onloadend = function() {
        var result = typeof reader.result === 'string' ? reader.result : '';
        var commaIdx = result.indexOf(',');
        var base64 = commaIdx !== -1 ? result.slice(commaIdx + 1) : result;
        if (window.CloudGuardDownload && base64) {
          window.CloudGuardDownload.postMessage(JSON.stringify({
            fileName: sanitizeFileName(fileName),
            mimeType: blob.type || '',
            base64: base64
          }));
        }
      };
      reader.readAsDataURL(blob);
    }).catch(function() {});
  }

  function handleAnchorNavigationOrDownload(anchor, event) {
    if (!anchor || anchor.tagName !== 'A') return false;
    var href = anchor.getAttribute('href') || anchor.href || '';
    if (!href) return false;

    var resolvedHref = href;
    try {
      if (href.indexOf('blob:') !== 0 && href.indexOf('data:') !== 0) {
        resolvedHref = new URL(href, window.location.href).toString();
      }
    } catch (e) {}

    var isBlob = resolvedHref.indexOf('blob:') === 0;
    var hasDownloadAttr = anchor.hasAttribute('download');
    var isInvoiceUrl = resolvedHref.indexOf('/api/payments/invoice/') !== -1;
    var isAttachmentUrl =
      resolvedHref.indexOf('response-content-disposition=attachment') !== -1 ||
      resolvedHref.indexOf('dl=1') !== -1;
    var isTargetBlank = (anchor.getAttribute('target') || '').toLowerCase() === '_blank';

    if (!isBlob && !hasDownloadAttr && !isAttachmentUrl && !isInvoiceUrl) {
      if (isTargetBlank && (resolvedHref.indexOf('http://') === 0 || resolvedHref.indexOf('https://') === 0)) {
        if (event && typeof event.preventDefault === 'function') {
          event.preventDefault();
        }
        window.location.href = resolvedHref;
        return true;
      }
      return false;
    }

    if (handledAnchors.has(anchor)) {
      return true;
    }
    handledAnchors.add(anchor);
    setTimeout(function() { handledAnchors.delete(anchor); }, 1000);

    if (event && typeof event.preventDefault === 'function') {
      event.preventDefault();
    }

    var fileName = anchor.getAttribute('download') || extractFileNameFromUrl(resolvedHref);

    if (isBlob) {
      forwardBlob(resolvedHref, fileName);
      return true;
    }

    if (window.CloudGuardDownload) {
      window.CloudGuardDownload.postMessage(JSON.stringify({
        fileName: sanitizeFileName(fileName),
        url: resolvedHref,
        authHeader: getActiveAuthHeader(),
        mimeType: isInvoiceUrl ? 'application/pdf' : ''
      }));
    }
    return true;
  }

  if (window.HTMLAnchorElement && HTMLAnchorElement.prototype) {
    var origAnchorClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function() {
      if (handleAnchorNavigationOrDownload(this, null)) {
        return;
      }
      return origAnchorClick.apply(this, arguments);
    };
  }

  document.addEventListener('click', function(event) {
    var target = event.target;
    var anchor = target && target.closest ? target.closest('a') : null;
    if (anchor) {
      handleAnchorNavigationOrDownload(anchor, event);
    }
  }, true);

  // --- Android WebView File & Directory Chooser Helpers ---
  (function setupWebViewPickerHooks() {
    window.__cgPendingPickerIsDirectory = false;
    window.__cgPendingPickerFlagAt = 0;

    function recordFileInputIntent(inputEl) {
      if (!inputEl || inputEl.tagName !== 'INPUT') return;
      var typeAttr = (inputEl.getAttribute('type') || inputEl.type || '').toLowerCase();
      if (typeAttr !== 'file') return;
      var isDir = Boolean(
        inputEl.webkitdirectory ||
        inputEl.hasAttribute('webkitdirectory') ||
        inputEl.hasAttribute('directory')
      );
      window.__cgPendingPickerIsDirectory = isDir;
      window.__cgPendingPickerFlagAt = Date.now();
    }

    if (window.HTMLInputElement && HTMLInputElement.prototype) {
      var origInputClick = HTMLInputElement.prototype.click;
      HTMLInputElement.prototype.click = function() {
        recordFileInputIntent(this);
        return origInputClick.apply(this, arguments);
      };
    }

    document.addEventListener('click', function(event) {
      var el = event && event.target && event.target.closest
        ? event.target.closest('input[type="file"]')
        : null;
      if (el) {
        recordFileInputIntent(el);
      }
    }, true);

    window.__cgConsumeDirectoryPickerFlag = function() {
      var flag = Boolean(
        window.__cgPendingPickerIsDirectory &&
        (Date.now() - (window.__cgPendingPickerFlagAt || 0) < 4000)
      );
      window.__cgPendingPickerIsDirectory = false;
      window.__cgPendingPickerFlagAt = 0;
      return flag;
    };

    var folderRelByNameSize = new Map();
    var folderRelByName = new Map();
    var folderRelAssigned = typeof WeakMap === 'function' ? new WeakMap() : null;

    window.__cgSetLastFolderRelativePaths = function(entries) {
      folderRelByNameSize.clear();
      folderRelByName.clear();
      if (!Array.isArray(entries)) return;
      for (var i = 0; i < entries.length; i++) {
        var entry = entries[i];
        if (!entry || !entry.relativePath || !entry.name) continue;
        var keyNS = String(entry.name) + '|' + String(Number(entry.size || 0));
        if (!folderRelByNameSize.has(keyNS)) folderRelByNameSize.set(keyNS, []);
        folderRelByNameSize.get(keyNS).push(String(entry.relativePath));
        var keyN = String(entry.name);
        if (!folderRelByName.has(keyN)) folderRelByName.set(keyN, []);
        folderRelByName.get(keyN).push(String(entry.relativePath));
      }
    };

    try {
      if (typeof File !== 'undefined' && File.prototype) {
        var desc = Object.getOwnPropertyDescriptor(File.prototype, 'webkitRelativePath');
        if (desc && desc.configurable && typeof desc.get === 'function') {
          var origRelGet = desc.get;
          Object.defineProperty(File.prototype, 'webkitRelativePath', {
            configurable: true,
            enumerable: desc.enumerable,
            get: function() {
              var nativeVal = '';
              try {
                nativeVal = origRelGet.call(this) || '';
              } catch (_) {}
              if (nativeVal) return nativeVal;
              if (folderRelAssigned && folderRelAssigned.has(this)) {
                return folderRelAssigned.get(this) || '';
              }
              var fname = String(this.name || '');
              var fsize = Number(this.size || 0);
              var keyNS = fname + '|' + String(fsize);
              var resolved = '';
              var nsQueue = folderRelByNameSize.get(keyNS);
              if (nsQueue && nsQueue.length > 0) {
                resolved = nsQueue.shift() || '';
              } else {
                var nQueue = folderRelByName.get(fname);
                if (nQueue && nQueue.length > 0) {
                  resolved = nQueue.shift() || '';
                }
              }
              if (resolved && folderRelAssigned) {
                folderRelAssigned.set(this, resolved);
              }
              return resolved;
            }
          });
        }
      }
    } catch (_) {}
  })();

  // --- Google Photos-Style Fast Scrollbar & Date Section Observer ---
  (function setupGooglePhotosFastScrollObserver() {
    window.__cgFastScrubbing = false;
    var fastScrollTargetFrac = null;
    var fastScrollRafId = 0;
    var fastScrollEmitTimer = 0;
    var lastEmittedSignature = '';
    var pendingUserScrollFlag = false;
    var cachedRawSections = [];
    var cachedSectionsList = [];
    var cachedMarkersList = [];
    var cachedIsPhotosRoute = false;
    var cachedSectionsPath = '';
    var cachedSectionsMaxScroll = -1;
    var cachedSectionsAt = 0;
    var sectionsDirty = true;

    function getScrollMetrics() {
      var se = document.scrollingElement || document.documentElement || document.body;
      var viewportH = window.innerHeight || document.documentElement.clientHeight || 700;
      var scrollH = (se && se.scrollHeight) || 0;
      var scrollY = window.scrollY || (se && se.scrollTop) || 0;
      var maxScroll = Math.max(0, scrollH - viewportH);
      return { se: se, viewportH: viewportH, scrollH: scrollH, scrollY: scrollY, maxScroll: maxScroll };
    }

    function extractMarkerLabel(rawLabel) {
      var text = String(rawLabel || '').trim();
      if (!text) return '';
      if (text === 'Today' || text === 'Yesterday') {
        try {
          return new Date().toLocaleDateString('en-US', { month: 'short' });
        } catch (_) {
          return 'Now';
        }
      }
      var yearMatch = text.match(/\b(19|20)\d{2}\b/);
      var monthMatch = text.match(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/i);
      if (yearMatch) {
        return yearMatch[0];
      }
      if (monthMatch) {
        return monthMatch[1].charAt(0).toUpperCase() + monthMatch[1].slice(1, 3).toLowerCase();
      }
      return text.length > 8 ? text.slice(0, 8) : text;
    }

    function collectSections(metrics) {
      var path = window.location.pathname || '';
      var isPhotosRoute = path === '/dashboard/photos' || path.indexOf('/photos') !== -1;
      var maxScroll = metrics.maxScroll;
      var scrollY = metrics.scrollY;
      var now = Date.now();
      var needsSectionScan = sectionsDirty ||
        path !== cachedSectionsPath ||
        Math.abs(maxScroll - cachedSectionsMaxScroll) > 4 ||
        (now - cachedSectionsAt) > 1500;

      if (needsSectionScan) {
        var mainEl = document.querySelector('main') || document;
        var headings = mainEl.querySelectorAll('section h2, [data-cg-date-section]');
        var rawSections = [];
        for (var i = 0; i < headings.length; i++) {
          var h = headings[i];
          var label = (h.textContent || '').trim();
          if (!label || label.length > 48) continue;
          var rectAnchor = h.closest ? (h.closest('section') || h) : h;
          if (!rectAnchor || typeof rectAnchor.getBoundingClientRect !== 'function') continue;
          var rect = rectAnchor.getBoundingClientRect();
          if (rect.width === 0 && rect.height === 0) continue;
          var docTop = Math.max(0, rect.top + scrollY);
          var frac = maxScroll > 0 ? Math.max(0, Math.min(1, (docTop - 56) / maxScroll)) : 0;
          rawSections.push({
            docTop: docTop,
            frac: Number(frac.toFixed(4)),
            label: label,
            marker: extractMarkerLabel(label)
          });
        }
        rawSections.sort(function(a, b) { return a.docTop - b.docTop; });

        var sections = [];
        var markers = [];
        var lastMarkerText = '';
        var lastMarkerFrac = -1;
        for (var s = 0; s < rawSections.length; s++) {
          var sec = rawSections[s];
          sections.push({ frac: sec.frac, label: sec.label });
          if (sec.marker && (sec.marker !== lastMarkerText) && (lastMarkerFrac < 0 || (sec.frac - lastMarkerFrac) >= 0.10)) {
            if (markers.length < 6) {
              markers.push({ frac: sec.frac, label: sec.marker });
              lastMarkerText = sec.marker;
              lastMarkerFrac = sec.frac;
            }
          }
        }
        cachedRawSections = rawSections;
        cachedSectionsList = sections;
        cachedMarkersList = markers.length > 1 ? markers : [];
        cachedIsPhotosRoute = isPhotosRoute;
        cachedSectionsPath = path;
        cachedSectionsMaxScroll = maxScroll;
        cachedSectionsAt = now;
        sectionsDirty = false;
      }

      var currentLabel = cachedRawSections.length > 0 ? cachedRawSections[0].label : '';
      var probeTop = scrollY + Math.min(180, metrics.viewportH * 0.25);
      for (var k = 0; k < cachedRawSections.length; k++) {
        if (cachedRawSections[k].docTop <= probeTop) {
          currentLabel = cachedRawSections[k].label;
        } else {
          break;
        }
      }

      var hasBlockingOverlay = Boolean(
        document.getElementById('cg-fullscreen-media-lightbox') ||
        document.getElementById('cg-video-launching-backdrop') ||
        document.querySelector('.fixed.inset-0.z-50')
      );
      var eligible = !hasBlockingOverlay &&
        metrics.maxScroll > 60 &&
        (cachedIsPhotosRoute || metrics.scrollH > metrics.viewportH * 1.5);

      return {
        eligible: eligible,
        isPhotosRoute: cachedIsPhotosRoute,
        frac: maxScroll > 0 ? Math.max(0, Math.min(1, scrollY / maxScroll)) : 0,
        label: currentLabel,
        sections: cachedSectionsList,
        markers: cachedMarkersList
      };
    }

    function emitFastScrollState(scrollActive) {
      try {
        if (!window.CloudGuardFastScroll) return;
        var metrics = getScrollMetrics();
        var data = collectSections(metrics);
        var activeFlag = Boolean(scrollActive || pendingUserScrollFlag);
        pendingUserScrollFlag = false;
        var roundedFrac = Math.round(data.frac * 1000) / 1000;
        var sig = [
          data.eligible ? 1 : 0,
          data.isPhotosRoute ? 1 : 0,
          activeFlag ? 1 : 0,
          roundedFrac,
          data.label,
          data.sections.length,
          data.markers.length
        ].join('|');
        if (!activeFlag && sig === lastEmittedSignature) return;
        lastEmittedSignature = sig;
        window.CloudGuardFastScroll.postMessage(JSON.stringify({
          eligible: data.eligible,
          isPhotosRoute: data.isPhotosRoute,
          scrollActive: activeFlag,
          frac: data.frac,
          label: data.label,
          sections: data.sections,
          markers: data.markers
        }));
      } catch (_) {}
    }

    function scheduleFastScrollEmit(scrollActive, delayMs) {
      if (scrollActive) pendingUserScrollFlag = true;
      if (fastScrollEmitTimer) return;
      fastScrollEmitTimer = setTimeout(function() {
        fastScrollEmitTimer = 0;
        emitFastScrollState(pendingUserScrollFlag);
      }, delayMs || 32);
    }

    window.__cgFastScrollToFraction = function(frac) {
      fastScrollTargetFrac = Math.max(0, Math.min(1, Number(frac) || 0));
      if (fastScrollRafId) return;
      fastScrollRafId = requestAnimationFrame(function() {
        fastScrollRafId = 0;
        if (fastScrollTargetFrac === null) return;
        var metrics = getScrollMetrics();
        if (metrics.maxScroll <= 0) return;
        var targetY = Math.round(fastScrollTargetFrac * metrics.maxScroll);
        window.scrollTo(0, targetY);
      });
    };

    window.__cgTriggerVisibleThumbScan = function() {
      try {
        if (typeof drainThumbRecoveryQueue === 'function') drainThumbRecoveryQueue();
        if (typeof window.__cgScheduleThumbScan === 'function') window.__cgScheduleThumbScan();
        var mainEl = document.querySelector('main');
        if (mainEl) {
          var vh = window.innerHeight || 700;
          var photosGridList = mainEl.querySelectorAll('div.group.relative.aspect-square');
          var photosListRows = mainEl.querySelectorAll('div.divide-y > div');
          var cards = mainEl.querySelectorAll('div.group.relative.aspect-square, div.group.relative.rounded-xl, div.divide-y > div, tbody tr');
          for (var i = 0; i < cards.length; i++) {
            var c = cards[i];
            if (!c || typeof c.getBoundingClientRect !== 'function') continue;
            var r = c.getBoundingClientRect();
            if (r.bottom >= -150 && r.top <= vh + 150) {
              if (typeof inspectThumbCardNeed === 'function') {
                inspectThumbCardNeed(c, photosGridList, photosListRows);
              }
              if (typeof queueThumbRecoveryForCard === 'function' && !c.querySelector('img:not([data-cg-thumb-failed="1"])')) {
                queueThumbRecoveryForCard(c, photosGridList, photosListRows);
              }
            }
          }
        }
        if (typeof drainIdlePrewarmQueue === 'function') drainIdlePrewarmQueue();
        if (typeof enqueueVisibleAndUpcomingPrewarm === 'function') enqueueVisibleAndUpcomingPrewarm();
      } catch (_) {}
    };

    window.__cgSetFastScrubbing = function(active) {
      window.__cgFastScrubbing = Boolean(active);
      if (window.__cgFastScrubbing) {
        if (typeof window.__cgPauseIdlePrewarm === 'function') {
          window.__cgPauseIdlePrewarm(1200);
        }
      } else {
        window.__cgTriggerVisibleThumbScan();
        scheduleFastScrollEmit(false, 40);
      }
    };

    window.addEventListener('scroll', function() {
      if (!window.__cgFastScrubbing) {
        scheduleFastScrollEmit(true, 64);
      }
    }, { passive: true });

    window.addEventListener('resize', function() {
      sectionsDirty = true;
      scheduleFastScrollEmit(false, 120);
    }, { passive: true });

    if (typeof MutationObserver === 'function') {
      var obsRoot = document.body || document.documentElement;
      if (obsRoot) {
        var fastScrollDomObserver = new MutationObserver(function() {
          sectionsDirty = true;
          scheduleFastScrollEmit(false, 220);
        });
        fastScrollDomObserver.observe(obsRoot, { childList: true, subtree: true });
      }
    }

    setTimeout(function() {
      emitFastScrollState(false);
    }, 350);
  })();

  // --- Native Android Google Account Picker & Sign-Out Bridge ---
  (function setupNativeGoogleAuthInterceptor() {
    var attachScheduled = false;

    function notifyNativeSignIn() {
      if (window.CloudGuardGoogleAuth) {
        window.CloudGuardGoogleAuth.postMessage(JSON.stringify({
          action: 'signIn',
          href: String(window.location.href || '')
        }));
      }
    }

    function notifyNativeSignOut() {
      if (window.CloudGuardGoogleAuth) {
        window.CloudGuardGoogleAuth.postMessage(JSON.stringify({
          action: 'signOut'
        }));
      }
    }

    function attachGoogleButtonOverlays() {
      try {
        var path = (window.location.pathname || '').toLowerCase();
        var isAuthRoute = path.indexOf('/login') === 0 ||
          path.indexOf('/register') === 0 ||
          path.indexOf('/signup') === 0 ||
          path.indexOf('/auth') === 0;
        if (!isAuthRoute || !window.CloudGuardGoogleAuth) return;

        var gsiTargets = document.querySelectorAll(
          'iframe[src*="accounts.google.com/gsi"], iframe[title*="Google"], .S9gUrf-YoZ4jf, [data-client_id]'
        );
        for (var i = 0; i < gsiTargets.length; i++) {
          var node = gsiTargets[i];
          if (node.closest && node.closest('.cf-turnstile')) continue;
          var nodeSrc = String((node.getAttribute && node.getAttribute('src')) || '');
          if (nodeSrc.indexOf('challenges.cloudflare.com') !== -1) continue;
          var host = node.parentElement || node;
          if (!host || host.querySelector('[data-cg-google-overlay="1"]')) continue;
          var computedPos = window.getComputedStyle ? window.getComputedStyle(host).position : '';
          if (!computedPos || computedPos === 'static') {
            host.style.position = 'relative';
          }
          var overlay = document.createElement('button');
          overlay.type = 'button';
          overlay.setAttribute('data-cg-google-overlay', '1');
          overlay.setAttribute('aria-label', 'Sign in with Google');
          overlay.style.cssText =
            'position:absolute;inset:0;width:100%;height:100%;' +
            'opacity:0;background:transparent;border:0;padding:0;margin:0;' +
            'z-index:30;cursor:pointer;-webkit-tap-highlight-color:transparent;';
          overlay.addEventListener('click', function(e) {
            e.preventDefault();
            e.stopPropagation();
            notifyNativeSignIn();
          }, true);
          host.appendChild(overlay);
        }
      } catch (_) {}
    }

    function scheduleAttach() {
      if (attachScheduled) return;
      attachScheduled = true;
      setTimeout(function() {
        attachScheduled = false;
        attachGoogleButtonOverlays();
      }, 120);
    }

    document.addEventListener('click', function(e) {
      try {
        var tgt = e && e.target;
        if (!tgt) return;
        var extAnchor = tgt.closest ? tgt.closest('a[href]') : null;
        if (extAnchor) {
          var extHref = String(extAnchor.getAttribute('href') || '').trim();
          if (/^(mailto|tel|sms|smsto|whatsapp|tg|upi|tez|gpay|phonepe|paytm|paytmmp|bhim|credpay|navi|intent):/i.test(extHref)) {
            if (String(extAnchor.getAttribute('target') || '').toLowerCase() === '_blank') {
              extAnchor.removeAttribute('target');
            }
            if (window.CloudGuardExternalLink) {
              e.preventDefault();
              e.stopPropagation();
              window.CloudGuardExternalLink.postMessage(extHref);
              return;
            }
          }
        }
        var anchor = tgt.closest ? tgt.closest('a[href*="accounts.google.com"]') : null;
        if (anchor) {
          var href = String(anchor.getAttribute('href') || '');
          if (href.indexOf('/o/oauth2') !== -1 || href.indexOf('/gsi/') !== -1) {
            e.preventDefault();
            e.stopPropagation();
            notifyNativeSignIn();
            return;
          }
        }
      } catch (_) {}
    }, true);

    if (typeof window.open === 'function') {
      var origWindowOpen = window.open;
      window.open = function(url) {
        var urlStr = String(url || '').trim();
        if (/^(mailto|tel|sms|smsto|whatsapp|tg|upi|tez|gpay|phonepe|paytm|paytmmp|bhim|credpay|navi|intent):/i.test(urlStr) && window.CloudGuardExternalLink) {
          window.CloudGuardExternalLink.postMessage(urlStr);
          return null;
        }
        if (urlStr.indexOf('accounts.google.com/o/oauth2') !== -1 ||
            urlStr.indexOf('accounts.google.com/gsi/') !== -1) {
          notifyNativeSignIn();
          return null;
        }
        return origWindowOpen.apply(window, arguments);
      };
    }

    if (typeof window.fetch === 'function') {
      var origFetchAuthObs = window.fetch;
      window.fetch = function(input) {
        var url = typeof input === 'string' ? input : (input && input.url ? input.url : '');
        if (url && (url.indexOf('/api/auth/logout') !== -1 || url.indexOf('/api/auth/account') !== -1)) {
          setTimeout(notifyNativeSignOut, 150);
        }
        return origFetchAuthObs.apply(this, arguments);
      };
    }

    if (typeof XMLHttpRequest !== 'undefined' && XMLHttpRequest.prototype && XMLHttpRequest.prototype.open) {
      var origXhrOpenAuth = XMLHttpRequest.prototype.open;
      XMLHttpRequest.prototype.open = function(method, url) {
        try {
          var u = String(url || '');
          var m = String(method || '').toUpperCase();
          if (u.indexOf('/api/auth/logout') !== -1 || (m === 'DELETE' && u.indexOf('/api/auth/account') !== -1)) {
            this.addEventListener('loadend', function() {
              setTimeout(notifyNativeSignOut, 150);
            });
          }
        } catch (_) {}
        return origXhrOpenAuth.apply(this, arguments);
      };
    }

    if (typeof MutationObserver === 'function') {
      var authObsRoot = document.body || document.documentElement;
      if (authObsRoot) {
        var authObserver = new MutationObserver(scheduleAttach);
        authObserver.observe(authObsRoot, { childList: true, subtree: true });
      }
    }

    attachGoogleButtonOverlays();
    setTimeout(attachGoogleButtonOverlays, 500);
    setTimeout(attachGoogleButtonOverlays, 1200);
  })();

  // --- Phase 1 Mobile UI Polish: PWA Install Card Removal & Multi-Select Chrome State ---
  (function installMobileUiPolishController() {
    if (window.__cgMobileUiPolishInstalled) return;
    window.__cgMobileUiPolishInstalled = true;

    function hidePwaInstallCard() {
      try {
        var nodes = document.querySelectorAll('h4, button, span');
        for (var i = 0; i < nodes.length; i++) {
          var txt = (nodes[i].textContent || '').trim();
          if (txt === 'Install CloudGuard App' || txt === 'Install on Device') {
            var card = nodes[i].closest('div.rounded-2xl');
            if (card && card.textContent && card.textContent.indexOf('Install CloudGuard App') !== -1) {
              if (card.getAttribute('data-cg-pwa-hidden') !== '1') {
                card.setAttribute('data-cg-pwa-hidden', '1');
                card.style.setProperty('display', 'none', 'important');
              }
            }
          }
        }
      } catch (_) {}
    }

    function hasActiveSelectionInDom() {
      try {
        var mainEl = document.querySelector('main');
        if (mainEl) {
          if (mainEl.querySelector(
            '[title="Deselect item"], ' +
            '[title="Deselect file"], ' +
            '[title="Deselect folder"], ' +
            '[title="Deselect"], ' +
            '[aria-label^="Deselect "], ' +
            'div.divide-y div.flex.items-center.gap-3 > div.w-5.h-5.rounded.bg-emerald-500'
          )) {
            return true;
          }
        }
        var pill = document.querySelector('div.fixed.bottom-6.left-1\\/2');
        if (pill && /\bselected\b/i.test(pill.textContent || '')) {
          return true;
        }
      } catch (_) {}
      return false;
    }

    function syncMobileUiPolish() {
      hidePwaInstallCard();
      if (document.body) {
        var active = hasActiveSelectionInDom();
        if (active) {
          document.body.classList.add('cg-multiselect-active');
        } else {
          document.body.classList.remove('cg-multiselect-active');
        }
      }
    }

    window.__cgSyncMultiSelectUi = syncMobileUiPolish;

    var polishRaf = 0;
    function scheduleSync() {
      if (polishRaf) return;
      polishRaf = requestAnimationFrame(function() {
        polishRaf = 0;
        syncMobileUiPolish();
      });
    }

    if (typeof MutationObserver === 'function') {
      var root = document.body || document.documentElement;
      if (root) {
        var obs = new MutationObserver(scheduleSync);
        obs.observe(root, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['title', 'aria-label', 'class']
        });
      }
    }

    document.addEventListener('click', scheduleSync, true);
    syncMobileUiPolish();
    setTimeout(syncMobileUiPolish, 200);
    setTimeout(syncMobileUiPolish, 800);
  })();

  // --- Initial Cold-Launch Mount & Paint Watcher ---
  (function installLaunchReadyWatcher() {
    if (window.__cgLaunchReadySent || window.__cgLaunchWatcherInstalled) return;
    window.__cgLaunchWatcherInstalled = true;

    var obs = null;
    var pollId = 0;

    function isReactRendered() {
      try {
        var root = document.getElementById('root') || document.querySelector('#root');
        if (root && root.children && root.children.length > 0) {
          var rect = root.getBoundingClientRect();
          if (rect && rect.height > 40) return true;
        }
        if (document.body && document.body.innerText && document.body.innerText.trim().length > 0) {
          return true;
        }
      } catch (_) {}
      return false;
    }

    function notifyAfterPaint() {
      if (window.__cgLaunchReadySent) return;
      window.__cgLaunchReadySent = true;
      if (obs) {
        try { obs.disconnect(); } catch (_) {}
        obs = null;
      }
      if (pollId) {
        clearInterval(pollId);
        pollId = 0;
      }
      requestAnimationFrame(function() {
        requestAnimationFrame(function() {
          try {
            if (window.CloudGuardLaunch && typeof window.CloudGuardLaunch.postMessage === 'function') {
              window.CloudGuardLaunch.postMessage('ready');
            }
          } catch (_) {}
        });
      });
    }

    if (isReactRendered()) {
      notifyAfterPaint();
      return;
    }

    if (typeof MutationObserver === 'function') {
      var target = document.documentElement || document.body;
      if (target) {
        obs = new MutationObserver(function() {
          if (isReactRendered()) notifyAfterPaint();
        });
        obs.observe(target, { childList: true, subtree: true });
      }
    }
    pollId = setInterval(function() {
      if (isReactRendered()) notifyAfterPaint();
    }, 80);
  })();

  try {
    if (!window.CloudGuardNative) {
      window.CloudGuardNative = {
        openCheckout: function(payload) {
          try {
            if (window.CloudGuardPayment && typeof window.CloudGuardPayment.postMessage === 'function') {
              window.CloudGuardPayment.postMessage(
                JSON.stringify(Object.assign({ type: 'startNativeCheckout' }, payload || {}))
              );
            }
          } catch (_) {}
        }
      };
    }
  } catch (_) {}

  window.__cgVerifyCashfreeOrder = function(reqId, orderId, metaJson, maxRetriesArg) {
    (async function() {
      var host = '';
      try { host = String(window.location.hostname || '').toLowerCase(); } catch (_) {}
      var apiBase = host.endsWith('cloudguard.site')
        ? 'https://api.cloudguard.site'
        : 'http://localhost:5000';
      var meta = {};
      try { meta = metaJson ? JSON.parse(metaJson) : {}; } catch (_) {}
      var rawTok = '';
      try {
        var keys = ['token', 'accessToken', 'authToken'];
        for (var k = 0; k < keys.length; k++) {
          var v = String(localStorage.getItem(keys[k]) || '').trim();
          if (v && v !== 'null' && v !== 'undefined' && v !== 'cookie-session') {
            rawTok = v;
            break;
          }
        }
      } catch (_) {}
      var headers = { 'X-CloudGuard-Platform': 'android' };
      if (rawTok) headers['Authorization'] = 'Bearer ' + rawTok;

      var maxRetries = (typeof maxRetriesArg === 'number' && maxRetriesArg >= 0)
        ? Math.floor(maxRetriesArg)
        : 0;
      var finalResult = {
        reqId: String(reqId || ''),
        orderId: String(orderId || ''),
        paid: false,
        status: 'UNKNOWN',
        error: ''
      };
      for (var attempt = 0; attempt <= maxRetries; attempt++) {
        try {
          var res = await fetch(apiBase + '/api/payments/verify/' + encodeURIComponent(orderId), {
            method: 'GET',
            credentials: 'include',
            headers: headers
          });
          var data = null;
          try { data = await res.json(); } catch (_) {}
          if (data && data.success) {
            try {
              sessionStorage.setItem('cloudguard_upgrade_welcome', JSON.stringify({
                planName: meta.planName || 'Pro Vault',
                storageGB: Number(meta.storageGB) || 100,
                billingCycle: meta.billingCycle || 'monthly',
                expiresAt: (data.subscription && data.subscription.expiresAt) || data.expiresAt || null
              }));
            } catch (_) {}
            try {
              window.dispatchEvent(new CustomEvent('cloudguard:subscription-updated'));
              window.dispatchEvent(new Event('cloudguard:storage-updated'));
            } catch (_) {}
            finalResult = {
              reqId: String(reqId || ''),
              orderId: String(orderId || ''),
              paid: true,
              status: 'PAID',
              error: ''
            };
            break;
          }
          var st = (data && data.status) ? String(data.status).toUpperCase() : '';
          finalResult.status = st || ('HTTP_' + res.status);
          if ((st === 'ACTIVE' || st === 'PENDING' || res.status === 202) && attempt < maxRetries) {
            await new Promise(function(resolve) { setTimeout(resolve, 1000); });
            continue;
          }
          break;
        } catch (err) {
          finalResult.error = (err && err.message) ? String(err.message) : 'Network error';
          if (attempt < maxRetries) {
            await new Promise(function(resolve) { setTimeout(resolve, 1000); });
            continue;
          }
        }
      }
      try {
        if (window.CloudGuardPayment && typeof window.CloudGuardPayment.postMessage === 'function') {
          window.CloudGuardPayment.postMessage(
            JSON.stringify(Object.assign({ type: 'verifyResult' }, finalResult))
          );
        }
      } catch (_) {}
    })();
  };
})();
''';

  late final WebViewController _controller;
  final Map<String, _PickedFileEntry> _pickedFilesByName =
      <String, _PickedFileEntry>{};
  final Map<String, String> _nativeThumbCache = <String, String>{};
  final Map<String, Future<String?>> _inFlightThumbJobs =
      <String, Future<String?>>{};

  bool _isInitialLaunchLoading = true;
  bool _initialLaunchOverlaySettled = false;
  bool _initialLaunchFadeComplete = false;
  Timer? _initialLaunchFallbackTimer;
  Timer? _initialLaunchSettleTimer;
  bool _hasNetworkError = false;
  String? _errorMessage;
  bool _isVideoOverlayOpen = false;
  bool _isGalleryOverlayOpen = false;
  bool _suppressCloseLightboxOnVideoExit = false;
  String _liveBrowserUserAgent = _chromeMobileUserAgent;
  String? _appCacheDirPath;
  int _videoRetrySeq = 0;
  int _galleryReqSeq = 0;
  final Map<String, Completer<String?>> _videoRetryCompleters =
      <String, Completer<String?>>{};
  final Map<String, Completer<Map<String, dynamic>?>> _galleryAccessCompleters =
      <String, Completer<Map<String, dynamic>?>>{};
  final Map<String, Completer<Map<String, dynamic>?>> _galleryDownloadCompleters =
      <String, Completer<Map<String, dynamic>?>>{};
  final Map<String, Completer<bool>> _galleryDeleteCompleters =
      <String, Completer<bool>>{};
  final Map<String, Completer<Map<String, dynamic>?>> _galleryImageBytesCompleters =
      <String, Completer<Map<String, dynamic>?>>{};
  final Map<String, _CachedGalleryAccess> _galleryAccessCache =
      <String, _CachedGalleryAccess>{};
  final Map<String, Future<Map<String, dynamic>?>> _inFlightAccessFetches =
      <String, Future<Map<String, dynamic>?>>{};
  final Map<String, Future<String?>> _inFlightImageFileJobs =
      <String, Future<String?>>{};
  final Map<String, HttpClient> _activeDownloadClients =
      <String, HttpClient>{};
  final Set<String> _cancelledDownloadIds = <String>{};
  final ValueNotifier<NativeVideoSource?> _videoSourceNotifier =
      ValueNotifier<NativeVideoSource?>(null);
  DateTime? _lastBackPressedAt;

  // --- Google Photos-Style Fast Scrollbar State ---
  bool _fastScrollEligible = false;
  bool _fastScrollVisible = false;
  bool _isFastScrubbing = false;
  double _fastScrollFraction = 0.0;
  double _fastScrollDragY = 0.0;
  String _fastScrollLabel = '';
  List<_FastScrollSection> _fastScrollSections = const <_FastScrollSection>[];
  List<_FastScrollSection> _fastScrollMarkers = const <_FastScrollSection>[];
  Timer? _fastScrollHideTimer;
  bool _fastScrollJsInFlight = false;
  double? _pendingFastScrollFrac;

  // --- Android System Share, Background Transfer & Native Google Auth State ---
  late final BackgroundTransferService _backgroundTransferService;
  late final ShareUploadService _shareUploadService;
  late final GoogleAuthService _googleAuthService;
  StreamSubscription<BackgroundTransferEvent>? _transferEventSub;
  final Set<String> _webBgUploadIds = <String>{};
  final Map<String, bool> _bgDownloadActiveIds = <String, bool>{};
  bool _nativeGoogleAuthInFlight = false;
  List<SharedUploadItem> _stagedShareItems = <SharedUploadItem>[];
  bool _showShareUploadSheet = false;
  bool _awaitingShareSignIn = false;
  Timer? _shareAuthPollTimer;
  bool _checkingShareAuthNow = false;
  Timer? _resumeWakeTimer;
  int _resumeRepaintTick = 0;

  // --- Cashfree Chrome Custom Tabs Checkout & Verification State ---
  Map<String, dynamic>? _activeCheckoutMeta;
  bool _isVerifyingPayment = false;
  Timer? _resumePaymentVerifyTimer;
  int _paymentVerifySeq = 0;
  int _checkoutEpoch = 0;
  final Map<String, Completer<Map<String, dynamic>>> _paymentVerifyCompleters =
      <String, Completer<Map<String, dynamic>>>{};

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _backgroundTransferService = BackgroundTransferService(
      transfersChannel: _transfersChannel,
      transferEventsChannel: _transferEventsChannel,
      shareChannel: _shareChannel,
      googleChannel: _googleAuthChannel,
      readLocalToken: _readWebViewLocalToken,
    );
    _shareUploadService = ShareUploadService(
      shareChannel: _shareChannel,
      thumbChannel: _nativeThumbChannel,
      googleChannel: _googleAuthChannel,
      readLocalToken: _readWebViewLocalToken,
      clearLocalSession: _clearWebViewLocalSession,
      backgroundTransferService: _backgroundTransferService,
      resolveUserAgent: _resolveAuthUserAgent,
    );
    _googleAuthService = GoogleAuthService(
      googleChannel: _googleAuthChannel,
      shareChannel: _shareChannel,
      persistWebSession: _persistAuthSessionToWebView,
      clearWebSession: _clearWebViewLocalSession,
      resolveUserAgent: _resolveAuthUserAgent,
      logoBytes: _resolvedSplashLogoBytes,
    );
    if (Platform.isAndroid) {
      _transferEventSub = _backgroundTransferService.events.listen(
        _onBackgroundTransferEvent,
      );
    }
    _shareChannel.setMethodCallHandler(_handleShareChannelCall);
    _downloadsChannel.setMethodCallHandler(_handleDownloadsChannelCall);
    _initialLaunchFallbackTimer = Timer(
      const Duration(seconds: 15),
      _dismissInitialLaunchOverlay,
    );
    _enableHighRefreshRate();
    unawaited(_initAppCacheDirPath());
    _initWebView();
    unawaited(_checkPendingSharedFiles());
    unawaited(_checkPendingPaymentReturn());
  }

  Future<void> _initAppCacheDirPath() async {
    try {
      final dir = await getTemporaryDirectory();
      if (mounted) {
        _appCacheDirPath = dir.path;
      }
    } catch (_) {}
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _initialLaunchFallbackTimer?.cancel();
    _initialLaunchFallbackTimer = null;
    _initialLaunchSettleTimer?.cancel();
    _initialLaunchSettleTimer = null;
    _resumeWakeTimer?.cancel();
    _resumeWakeTimer = null;
    _resumePaymentVerifyTimer?.cancel();
    _resumePaymentVerifyTimer = null;
    for (final completer in _paymentVerifyCompleters.values) {
      if (!completer.isCompleted) {
        completer.complete(<String, dynamic>{'paid': false});
      }
    }
    _paymentVerifyCompleters.clear();
    for (final completer in _videoRetryCompleters.values) {
      if (!completer.isCompleted) {
        completer.complete(null);
      }
    }
    _videoRetryCompleters.clear();
    for (final completer in _galleryAccessCompleters.values) {
      if (!completer.isCompleted) completer.complete(null);
    }
    _galleryAccessCompleters.clear();
    for (final completer in _galleryDownloadCompleters.values) {
      if (!completer.isCompleted) completer.complete(null);
    }
    _galleryDownloadCompleters.clear();
    for (final completer in _galleryDeleteCompleters.values) {
      if (!completer.isCompleted) completer.complete(false);
    }
    _galleryDeleteCompleters.clear();
    for (final completer in _galleryImageBytesCompleters.values) {
      if (!completer.isCompleted) completer.complete(null);
    }
    _galleryImageBytesCompleters.clear();
    _galleryAccessCache.clear();
    _inFlightAccessFetches.clear();
    _inFlightImageFileJobs.clear();
    for (final client in _activeDownloadClients.values) {
      try {
        client.close(force: true);
      } catch (_) {}
    }
    _activeDownloadClients.clear();
    _cancelledDownloadIds.clear();
    _fastScrollHideTimer?.cancel();
    _fastScrollHideTimer = null;
    _shareAuthPollTimer?.cancel();
    _shareAuthPollTimer = null;
    _transferEventSub?.cancel();
    _transferEventSub = null;
    _shareChannel.setMethodCallHandler(null);
    _downloadsChannel.setMethodCallHandler(null);
    _videoSourceNotifier.dispose();
    super.dispose();
  }

  @override
  void didChangePlatformBrightness() {
    super.didChangePlatformBrightness();
    SystemChrome.setSystemUIOverlayStyle(
      _cloudGuardOverlayStyle(
        WidgetsBinding.instance.platformDispatcher.platformBrightness,
      ),
    );
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      _handleAppResumed();
    }
  }

  void _handleAppResumed() {
    if (!mounted) return;
    WidgetsBinding.instance.scheduleFrame();
    setState(() {
      _resumeRepaintTick = (_resumeRepaintTick + 1) & 0x3FFFFFFF;
    });
    if (Platform.isAndroid) {
      unawaited(_downloadsChannel.invokeMethod<bool>('wakeWebViewSurface'));
    }
    unawaited(_nudgeWebViewCompositor());
    _resumeWakeTimer?.cancel();
    _resumeWakeTimer = Timer(const Duration(milliseconds: 90), () {
      if (!mounted) return;
      WidgetsBinding.instance.scheduleFrame();
      if (Platform.isAndroid) {
        unawaited(_downloadsChannel.invokeMethod<bool>('wakeWebViewSurface'));
      }
      unawaited(_nudgeWebViewCompositor());
    });
    final pendingCheckout = _activeCheckoutMeta;
    if (pendingCheckout != null && !_isVerifyingPayment) {
      final orderId = (pendingCheckout['orderId'] ?? '').toString().trim();
      if (orderId.isNotEmpty) {
        _resumePaymentVerifyTimer?.cancel();
        _resumePaymentVerifyTimer = Timer(const Duration(milliseconds: 220), () {
          if (!mounted || _isVerifyingPayment) return;
          final currentMeta = _activeCheckoutMeta;
          if (currentMeta == null) return;
          final currentOrderId = (currentMeta['orderId'] ?? '').toString().trim();
          if (currentOrderId.isNotEmpty) {
            unawaited(_verifyActiveCashfreeCheckout(currentOrderId, triggeredByDeepLink: false));
          }
        });
      }
    }
  }

  Future<void> _nudgeWebViewCompositor() async {
    try {
      await _controller.runJavaScript('''
(function() {
  try {
    var root = document.documentElement;
    if (!root) return;
    if (root.style.transform) root.style.transform = '';
    if (document.body && document.body.style.transform) {
      document.body.style.transform = '';
    }
    root.style.outline = '1px solid transparent';
    void root.offsetHeight;
    requestAnimationFrame(function() {
      try {
        root.style.outline = '';
        if (root.style.transform) root.style.transform = '';
        if (document.body && document.body.style.transform) {
          document.body.style.transform = '';
        }
      } catch (_) {}
    });
  } catch (_) {}
})();
''');
    } catch (_) {
      // Ignore if controller is not ready or page is navigating.
    }
  }

  void _dismissInitialLaunchOverlay() {
    _initialLaunchFallbackTimer?.cancel();
    _initialLaunchFallbackTimer = null;
    _initialLaunchSettleTimer?.cancel();
    _initialLaunchSettleTimer = null;
    if (_initialLaunchOverlaySettled && !_isInitialLaunchLoading) return;
    _initialLaunchOverlaySettled = true;
    if (!mounted) return;
    setState(() {
      _isInitialLaunchLoading = false;
    });
  }

  Future<void> _scheduleInitialLaunchDismissAfterFirstPaint() async {
    if (_initialLaunchOverlaySettled || !_isInitialLaunchLoading) return;
    try {
      final raw = await _controller.runJavaScriptReturningResult(
        '(function(){try{var r=document.getElementById("root")||document.querySelector("#root");'
        'if(r&&r.children&&r.children.length>0){var rect=r.getBoundingClientRect();if(rect&&rect.height>40)return true;}'
        'if(document.body&&document.body.innerText&&document.body.innerText.trim().length>0)return true;'
        '}catch(_){}return false;})()',
      );
      final isMounted = raw == true || raw.toString().toLowerCase() == 'true';
      if (!isMounted || !mounted || _initialLaunchOverlaySettled) return;
      await _controller.runJavaScript(
        'requestAnimationFrame(function() { requestAnimationFrame(function() {}); });',
      );
    } catch (_) {
      return;
    }
    if (!mounted || _initialLaunchOverlaySettled) return;
    _initialLaunchSettleTimer?.cancel();
    _initialLaunchSettleTimer = Timer(
      const Duration(milliseconds: 120),
      _dismissInitialLaunchOverlay,
    );
  }

  Future<void> _enableHighRefreshRate() async {
    if (!Platform.isAndroid) return;
    try {
      await FlutterDisplayMode.setHighRefreshRate();
    } catch (_) {
      // Ignore on unsupported devices or non-Android runtimes.
    }
  }

  String _buildWebBridgeScript() => _webBridgeScriptTemplate;

  Future<void> _heicSerialQueue = Future<void>.value();

  static const String _fallbackMobileAuthUserAgent =
      'Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 '
      '(KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 CloudGuardApp/1.0.0';

  Future<String> _resolveAuthUserAgent() async {
    try {
      final webUa = (await _controller.getUserAgent())?.trim() ?? '';
      if (webUa.isNotEmpty) {
        final sanitized = _sanitizeChromeMobileUserAgent(webUa);
        if (sanitized.contains('Android') && sanitized.contains('Mobile')) {
          return sanitized;
        }
      }
    } catch (_) {}
    if (_liveBrowserUserAgent.trim().isNotEmpty &&
        _liveBrowserUserAgent.contains('Android') &&
        _liveBrowserUserAgent.contains('Mobile')) {
      return _sanitizeChromeMobileUserAgent(_liveBrowserUserAgent);
    }
    return _fallbackMobileAuthUserAgent;
  }

  static String _sanitizeChromeMobileUserAgent(String ua) {
    final cleanBaseUa = ua
        .replaceAll(RegExp(r';\s*wv(?=\)|\b|;)', caseSensitive: false), '')
        .replaceAll(RegExp(r'\bVersion/\d+(?:\.\d+)*\s*', caseSensitive: false), '')
        .replaceAll(RegExp(r'\s{2,}'), ' ')
        .trim();
    if (cleanBaseUa.isEmpty) return _chromeMobileUserAgent;
    return cleanBaseUa.contains('CloudGuardApp/')
        ? cleanBaseUa
        : '$cleanBaseUa CloudGuardApp/1.0.0';
  }

  static bool _isUpiOrIntentUrl(String url) {
    final lower = url.trim().toLowerCase();
    return lower.startsWith('upi://') ||
        lower.startsWith('tez://') ||
        lower.startsWith('gpay://') ||
        lower.startsWith('phonepe://') ||
        lower.startsWith('paytmmp://') ||
        lower.startsWith('paytm://') ||
        lower.startsWith('bhim://') ||
        lower.startsWith('credpay://') ||
        lower.startsWith('navi://') ||
        lower.startsWith('intent://');
  }

  Future<void> _launchUpiIntent(String url) async {
    bool launched = false;
    if (Platform.isAndroid) {
      try {
        launched =
            await _downloadsChannel.invokeMethod<bool>(
              'launchUpiIntent',
              <String, dynamic>{'url': url},
            ) ??
            false;
      } catch (err) {
        debugPrint('Failed to launch UPI intent ($url): $err');
      }
    }
    if (!launched && mounted) {
      ScaffoldMessenger.of(context)
        ..hideCurrentSnackBar()
        ..showSnackBar(
          SnackBar(
            content: const Text(
              'No UPI app found on this device',
              style: TextStyle(color: Color(0xFFFAFAFA), fontSize: 13),
            ),
            backgroundColor: const Color(0xFF171717),
            behavior: SnackBarBehavior.floating,
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(12),
              side: const BorderSide(color: Color(0xFF262626)),
            ),
          ),
        );
    }
  }

  static bool _isWebViewInternalScheme(String scheme) {
    return scheme.isEmpty ||
        scheme == 'http' ||
        scheme == 'https' ||
        scheme == 'about' ||
        scheme == 'blob' ||
        scheme == 'data' ||
        scheme == 'javascript';
  }

  static String _extractMailtoAddress(String rawUrl, Uri? parsedUri) {
    final pathAddr = Uri.decodeComponent(parsedUri?.path ?? '').trim();
    if (pathAddr.isNotEmpty) return pathAddr;
    final stripped = rawUrl.replaceFirst(
      RegExp(r'^mailto:', caseSensitive: false),
      '',
    );
    final qIdx = stripped.indexOf('?');
    final addr = (qIdx >= 0 ? stripped.substring(0, qIdx) : stripped).trim();
    return Uri.decodeComponent(addr);
  }

  Future<void> _handleExternalSchemeNavigation(String url) async {
    if (_isUpiOrIntentUrl(url)) {
      await _launchUpiIntent(url);
      return;
    }

    final uri = Uri.tryParse(url);
    final scheme = (uri?.scheme ?? '').toLowerCase();
    bool launched = false;
    if (Platform.isAndroid) {
      try {
        launched =
            await _downloadsChannel.invokeMethod<bool>(
              'launchExternalUri',
              <String, dynamic>{'url': url},
            ) ??
            false;
      } catch (err) {
        debugPrint('Failed to launch external URI ($url): $err');
      }
    }

    if (launched || !mounted) return;

    if (scheme == 'mailto') {
      final email = _extractMailtoAddress(url, uri);
      if (email.isNotEmpty) {
        await Clipboard.setData(ClipboardData(text: email));
      }
      if (!mounted) return;
      final label = email.isNotEmpty
          ? 'No email app found — copied $email'
          : 'No email app found on this device';
      ScaffoldMessenger.of(context)
        ..hideCurrentSnackBar()
        ..showSnackBar(
          SnackBar(
            content: Text(
              label,
              style: const TextStyle(color: Color(0xFFFAFAFA), fontSize: 13),
            ),
            backgroundColor: const Color(0xFF171717),
            behavior: SnackBarBehavior.floating,
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(12),
              side: const BorderSide(color: Color(0xFF262626)),
            ),
          ),
        );
      return;
    }

    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(
        SnackBar(
          content: const Text(
            'No app found to open this link',
            style: TextStyle(color: Color(0xFFFAFAFA), fontSize: 13),
          ),
          backgroundColor: const Color(0xFF171717),
          behavior: SnackBarBehavior.floating,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(12),
            side: const BorderSide(color: Color(0xFF262626)),
          ),
        ),
      );
  }

  Future<void> _initWebView() async {
    _controller = WebViewController()
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..setBackgroundColor(_bgDark)
      ..addJavaScriptChannel(
        'CloudGuardDownload',
        onMessageReceived: _handleDownloadChannelMessage,
      )
      ..addJavaScriptChannel(
        'CloudGuardDownloadCancel',
        onMessageReceived: _handleDownloadCancelChannelMessage,
      )
      ..addJavaScriptChannel(
        'CloudGuardUploadCancel',
        onMessageReceived: _handleUploadCancelChannelMessage,
      )
      ..addJavaScriptChannel(
        'CloudGuardThumb',
        onMessageReceived: _handleThumbChannelMessage,
      )
      ..addJavaScriptChannel(
        'CloudGuardHeic',
        onMessageReceived: _handleHeicChannelMessage,
      )
      ..addJavaScriptChannel(
        'CloudGuardMediaCache',
        onMessageReceived: _handleMediaCacheChannelMessage,
      )
      ..addJavaScriptChannel(
        'CloudGuardVideo',
        onMessageReceived: _handleVideoChannelMessage,
      )
      ..addJavaScriptChannel(
        'CloudGuardVideoNav',
        onMessageReceived: _handleVideoNavChannelMessage,
      )
      ..addJavaScriptChannel(
        'CloudGuardGallery',
        onMessageReceived: _handleGalleryChannelMessage,
      )
      ..addJavaScriptChannel(
        'CloudGuardGalleryNav',
        onMessageReceived: _handleGalleryNavChannelMessage,
      )
      ..addJavaScriptChannel(
        'CloudGuardPrint',
        onMessageReceived: _handlePrintChannelMessage,
      )
      ..addJavaScriptChannel(
        'CloudGuardFastScroll',
        onMessageReceived: _handleFastScrollChannelMessage,
      )
      ..addJavaScriptChannel(
        'CloudGuardGoogleAuth',
        onMessageReceived: _handleGoogleAuthChannelMessage,
      )
      ..addJavaScriptChannel(
        'CloudGuardLaunch',
        onMessageReceived: (_) => _dismissInitialLaunchOverlay(),
      )
      ..addJavaScriptChannel(
        'CloudGuardExternalLink',
        onMessageReceived: (message) {
          final targetUrl = message.message.trim();
          if (targetUrl.isEmpty) return;
          unawaited(_handleExternalSchemeNavigation(targetUrl));
        },
      )
      ..addJavaScriptChannel(
        'CloudGuardPayment',
        onMessageReceived: _handlePaymentChannelMessage,
      )
      ..setNavigationDelegate(
        NavigationDelegate(
          onProgress: (_) {},
          onPageStarted: (_) async {
            if (!mounted) return;
            try {
              await _controller.runJavaScript("window.__CG_NATIVE_APP__ = true;");
            } catch (_) {}
            if (_hasNetworkError || _errorMessage != null) {
              setState(() {
                _hasNetworkError = false;
                _errorMessage = null;
              });
            }
            try {
              if (Platform.isAndroid) {
                unawaited(_downloadsChannel.invokeMethod<bool>('configureWebView'));
              }
              await _controller.runJavaScript(_buildWebBridgeScript());
            } catch (_) {
              // Ignore transient navigation execution errors.
            }
          },
          onPageFinished: (_) async {
            if (!mounted) return;
            try {
              await _controller.runJavaScript(_buildWebBridgeScript());
              final uaRaw = await _controller
                  .runJavaScriptReturningResult('navigator.userAgent');
              final uaStr = uaRaw.toString();
              final cleanedUa = (uaStr.startsWith('"') && uaStr.endsWith('"') && uaStr.length >= 2)
                  ? uaStr.substring(1, uaStr.length - 1)
                  : uaStr;
              if (cleanedUa.isNotEmpty && cleanedUa != 'null') {
                _liveBrowserUserAgent =
                    _sanitizeChromeMobileUserAgent(cleanedUa);
              }
            } catch (_) {
              // Ignore transient navigation execution errors.
            }
            if (!_initialLaunchOverlaySettled) {
              unawaited(_scheduleInitialLaunchDismissAfterFirstPaint());
            }
            if (_awaitingShareSignIn && _stagedShareItems.isNotEmpty) {
              unawaited(_verifyAndResumeShareAfterSignIn());
            }
            if (Platform.isAndroid) {
              unawaited(_syncActiveTransfersToHeader());
            }
          },
          onNavigationRequest: (request) {
            final url = request.url;
            if (_isUpiOrIntentUrl(url)) {
              unawaited(_launchUpiIntent(url));
              return NavigationDecision.prevent;
            }
            final uri = Uri.tryParse(url);
            final scheme = (uri?.scheme ?? '').toLowerCase();
            final prefixScheme = scheme.isNotEmpty
                ? scheme
                : (url.contains(':') ? url.split(':').first.toLowerCase() : '');
            if (!_isWebViewInternalScheme(prefixScheme)) {
              unawaited(_handleExternalSchemeNavigation(url));
              return NavigationDecision.prevent;
            }
            final host = (uri?.host ?? '').toLowerCase();
            if (host == 'challenges.cloudflare.com' ||
                host.endsWith('.cloudflare.com')) {
              return NavigationDecision.navigate;
            }
            if (url.contains('accounts.google.com/o/oauth2') ||
                url.contains('accounts.google.com/gsi/select') ||
                url.contains('accounts.google.com/v3/signin')) {
              unawaited(_triggerNativeGoogleSignInFromWebView());
              return NavigationDecision.prevent;
            }
            if (!request.isMainFrame) {
              return NavigationDecision.navigate;
            }
            final isInvoice = url.contains('/api/payments/invoice/');
            final isAttachment =
                url.contains('response-content-disposition=attachment') ||
                url.contains('&dl=1') ||
                url.contains('?dl=1');
            if (isAttachment || isInvoice) {
              unawaited(
                _downloadUrlAndSave(
                  url,
                  _extractFileNameFromUrl(url),
                  mimeType: isInvoice ? 'application/pdf' : null,
                ),
              );
              return NavigationDecision.prevent;
            }
            return NavigationDecision.navigate;
          },
          onWebResourceError: (error) {
            final failingUrl = (error.url ?? '').trim();
            final failingScheme =
                (Uri.tryParse(failingUrl)?.scheme ?? '').toLowerCase();
            final isNonHttpUrl =
                failingUrl.isNotEmpty &&
                failingScheme.isNotEmpty &&
                failingScheme != 'http' &&
                failingScheme != 'https';
            final isUnknownScheme = error.description
                .toUpperCase()
                .contains('ERR_UNKNOWN_URL_SCHEME');
            if (isNonHttpUrl || isUnknownScheme) {
              return;
            }
            if (error.isForMainFrame == true && mounted) {
              _dismissInitialLaunchOverlay();
              setState(() {
                _hasNetworkError = true;
                _errorMessage = error.description.isNotEmpty
                    ? error.description
                    : 'Unable to reach CloudGuard. Check your connection.';
              });
            }
          },
        ),
      );

    final platformController = _controller.platform;
    if (platformController is AndroidWebViewController) {
      await platformController.setAllowFileAccess(true);
      await platformController.setAllowContentAccess(true);
      await platformController.setMixedContentMode(MixedContentMode.alwaysAllow);
      await platformController.setMediaPlaybackRequiresUserGesture(false);
      final cookieManager = WebViewCookieManager().platform;
      if (cookieManager is AndroidWebViewCookieManager) {
        await cookieManager.setAcceptThirdPartyCookies(platformController, true);
      }
      await _downloadsChannel.invokeMethod<bool>('configureWebView');
      await platformController.setOnShowFileSelector(
        (FileSelectorParams params) async {
          try {
            var isDirectory = false;
            try {
              final rawDirFlag = await _controller.runJavaScriptReturningResult(
                'Boolean(window.__cgConsumeDirectoryPickerFlag && window.__cgConsumeDirectoryPickerFlag())',
              );
              isDirectory = rawDirFlag == true ||
                  rawDirFlag.toString().toLowerCase() == 'true';
            } catch (_) {}

            final rawPicked = await _downloadsChannel.invokeMethod<List<dynamic>>(
              'pickWebViewFiles',
              <String, dynamic>{
                'allowMultiple':
                    isDirectory || params.mode == FileSelectorMode.openMultiple,
                'isDirectory': isDirectory,
                'isCaptureEnabled': params.isCaptureEnabled,
                'acceptTypes': params.acceptTypes,
              },
            );
            if (rawPicked == null || rawPicked.isEmpty) {
              return <String>[];
            }

            final uris = <String>[];
            final relEntries = <Map<String, dynamic>>[];
            final bgUploadJobs = <Map<String, dynamic>>[];
            for (final rawItem in rawPicked) {
              if (rawItem is! Map) continue;
              final uriStr = (rawItem['uri'] ?? '').toString().trim();
              final name = (rawItem['name'] ?? '').toString().trim();
              final rawMime = (rawItem['mimeType'] ?? '').toString().trim();
              final relPath = (rawItem['relativePath'] ?? '').toString().trim();
              final sizeVal = rawItem['size'] is num
                  ? (rawItem['size'] as num).toInt()
                  : 0;
              if (uriStr.isEmpty) continue;

              uris.add(uriStr);
              final effectiveName =
                  name.isNotEmpty ? name : 'file_${uris.length}';
              final effectiveMime =
                  rawMime.isNotEmpty ? rawMime : _inferMediaMime(effectiveName);
              _pickedFilesByName[effectiveName] = _PickedFileEntry(
                name: effectiveName,
                pathOrUri: uriStr,
                mimeType: effectiveMime,
              );
              unawaited(
                _resolveNativeThumbnail(effectiveName, effectiveMime),
              );
              bgUploadJobs.add(<String, dynamic>{
                'id': 'web_${DateTime.now().microsecondsSinceEpoch}_${uris.length}',
                'uriOrPath': uriStr,
                'name': effectiveName,
                'mimeType': effectiveMime ?? 'application/octet-stream',
                'size': sizeVal,
              });
              if (relPath.isNotEmpty) {
                relEntries.add(<String, dynamic>{
                  'name': effectiveName,
                  'size': sizeVal,
                  'relativePath': relPath,
                });
              }
            }

            if (relEntries.isNotEmpty && mounted) {
              try {
                await _controller.runJavaScript(
                  'window.__cgSetLastFolderRelativePaths && '
                  'window.__cgSetLastFolderRelativePaths(${jsonEncode(relEntries)});',
                );
              } catch (_) {}
            }

            if (Platform.isAndroid &&
                !isDirectory &&
                bgUploadJobs.isNotEmpty &&
                await _shouldRouteWebPickToBackgroundService()) {
              String? activeFolderId;
              try {
                final curUrlStr = await _controller.currentUrl();
                final curUri = curUrlStr != null ? Uri.tryParse(curUrlStr) : null;
                final f = curUri?.queryParameters['folder']?.trim() ?? '';
                if (f.isNotEmpty) activeFolderId = f;
              } catch (_) {}

              final enqueuedIds =
                  await _backgroundTransferService.enqueueBackgroundUpload(
                jobs: bgUploadJobs,
                folderId: activeFolderId,
              );
              if (enqueuedIds.isNotEmpty) {
                _webBgUploadIds.addAll(enqueuedIds);
                for (var idx = 0; idx < enqueuedIds.length && idx < bgUploadJobs.length; idx++) {
                  final job = bgUploadJobs[idx];
                  final jSize = (job['size'] is num) ? (job['size'] as num).toInt() : 0;
                  unawaited(
                    _emitHeaderUploadEvent(
                      id: enqueuedIds[idx],
                      name: _sanitizeFileName((job['name'] ?? 'file').toString()),
                      size: jSize,
                      progress: 1,
                      loaded: 0,
                      total: jSize,
                      status: 'uploading',
                      stage: 'preparing',
                    ),
                  );
                }
                if (mounted) {
                  final label = bgUploadJobs.length == 1
                      ? 'Uploading ${bgUploadJobs.first['name']} in background'
                      : 'Uploading ${bgUploadJobs.length} files in background';
                  ScaffoldMessenger.of(context)
                    ..hideCurrentSnackBar()
                    ..showSnackBar(
                      SnackBar(
                        content: Text(
                          '$label (notification & header tray show live progress)',
                          style: const TextStyle(color: Colors.white),
                        ),
                        backgroundColor: const Color(0xFF065F46),
                        duration: const Duration(seconds: 3),
                        behavior: SnackBarBehavior.floating,
                      ),
                    );
                }
                return <String>[];
              }
            }

            return uris;
          } catch (_) {
            return <String>[];
          }
        },
      );
    }

    await _controller.enableZoom(false);
    try {
      final nativeUa = (await _controller.getUserAgent())?.trim() ?? '';
      final resolvedUa = nativeUa.isNotEmpty
          ? _sanitizeChromeMobileUserAgent(nativeUa)
          : _sanitizeChromeMobileUserAgent(_chromeMobileUserAgent);
      _liveBrowserUserAgent = resolvedUa;
      await _controller.setUserAgent(resolvedUa);
    } catch (_) {
      final fallbackUa = _sanitizeChromeMobileUserAgent(_chromeMobileUserAgent);
      _liveBrowserUserAgent = fallbackUa;
      await _controller.setUserAgent(fallbackUa);
    }
    await _controller.clearCache();
    await _controller.loadRequest(_initialUri);
  }

  Future<void> _handlePrintChannelMessage(JavaScriptMessage message) async {
    if (!Platform.isAndroid) return;
    try {
      await _downloadsChannel.invokeMethod<bool>(
        'printWebView',
        const <String, dynamic>{'jobName': 'CloudGuard_Invoice'},
      );
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Unable to open print dialog.'),
            backgroundColor: Color(0xFFB91C1C),
          ),
        );
      }
    }
  }

  Future<void> _handleHeicChannelMessage(JavaScriptMessage message) async {
    _heicSerialQueue = _heicSerialQueue.then((_) async {
      await _processHeicChannelMessage(message.message);
    }).catchError((Object _) {});
    await _heicSerialQueue;
  }

  Future<void> _processHeicChannelMessage(String rawMessage) async {
    String? requestId;
    try {
      final decoded = jsonDecode(rawMessage);
      if (decoded is! Map) return;
      final op = decoded['op']?.toString() ?? '';

      if (op == 'appendChunk') {
        final transferId = decoded['transferId']?.toString() ?? '';
        final base64Chunk = decoded['base64Chunk']?.toString() ?? '';
        final reset = decoded['reset'] == true;
        if (transferId.isEmpty || base64Chunk.isEmpty) return;
        await _nativeThumbChannel.invokeMethod<bool>(
          'appendHeicChunk',
          <String, dynamic>{
            'transferId': transferId,
            'base64Chunk': base64Chunk,
            'reset': reset,
          },
        );
        return;
      }

      if (op == 'decode') {
        requestId = decoded['requestId']?.toString();
        final transferId = decoded['transferId']?.toString() ?? '';
        final cacheKey = decoded['cacheKey']?.toString() ?? '';
        if (requestId == null ||
            requestId.isEmpty ||
            transferId.isEmpty ||
            cacheKey.isEmpty) {
          return;
        }

        final result = await _nativeThumbChannel.invokeMapMethod<String, dynamic>(
          'decodeHeicChunksToJpeg',
          <String, dynamic>{
            'transferId': transferId,
            'cacheKey': cacheKey,
          },
        );

        final jpegPath = result?['jpegPath']?.toString() ?? '';
        final byteLength = (result?['byteLength'] as num?)?.toInt() ?? 0;
        if (jpegPath.isEmpty || byteLength <= 0) {
          throw StateError('Empty JPEG decode result');
        }

        const chunkBytes = 307200; // 300 KB raw -> ~400 KB base64
        var offset = 0;
        while (offset < byteLength) {
          final sliceB64 = await _nativeThumbChannel.invokeMethod<String>(
            'readJpegChunk',
            <String, dynamic>{
              'jpegPath': jpegPath,
              'offset': offset,
              'length': chunkBytes,
            },
          );
          if (sliceB64 == null || sliceB64.isEmpty) {
            break;
          }
          if (!mounted) return;
          await _controller.runJavaScript(
            'window.__cgHeicReceiveChunk && '
            'window.__cgHeicReceiveChunk('
            '${jsonEncode(requestId)}, $offset, $byteLength, ${jsonEncode(sliceB64)});',
          );
          offset += chunkBytes;
        }

        if (!mounted) return;
        await _controller.runJavaScript(
          'window.__cgHeicFinish && '
          'window.__cgHeicFinish(${jsonEncode(requestId)}, true, null);',
        );
      }
    } catch (e) {
      debugPrint('[CloudGuardHeic] chunked decode failed: $e');
      if (mounted && requestId != null && requestId.isNotEmpty) {
        try {
          await _controller.runJavaScript(
            'window.__cgHeicFinish && '
            'window.__cgHeicFinish(${jsonEncode(requestId)}, false, ${jsonEncode(e.toString())});',
          );
        } catch (_) {}
      }
    }
  }

  Future<void> _handleMediaCacheChannelMessage(JavaScriptMessage message) async {
    String? requestId;
    try {
      final decoded = jsonDecode(message.message);
      if (decoded is! Map) return;
      final op = decoded['op']?.toString() ?? '';

      if (op == 'getCachedJpeg') {
        requestId = decoded['requestId']?.toString();
        final fileId = decoded['fileId']?.toString() ?? '';
        if (requestId == null || requestId.isEmpty || fileId.isEmpty) {
          return;
        }

        final result = await _nativeThumbChannel.invokeMapMethod<String, dynamic>(
          'getDiskCachedJpeg',
          <String, dynamic>{'fileId': fileId},
        );
        if (!mounted) return;

        if (result == null || result['exists'] != true) {
          await _controller.runJavaScript(
            'window.__cgMediaCacheFinish && '
            'window.__cgMediaCacheFinish(${jsonEncode(requestId)}, false);',
          );
          return;
        }

        final inlineB64 = result['base64']?.toString();
        if (inlineB64 != null && inlineB64.isNotEmpty) {
          await _controller.runJavaScript(
            'window.__cgMediaCacheReceiveInline && '
            'window.__cgMediaCacheReceiveInline('
            '${jsonEncode(requestId)}, ${jsonEncode(inlineB64)});',
          );
          return;
        }

        final jpegPath = result['jpegPath']?.toString() ?? '';
        final byteLength = (result['byteLength'] as num?)?.toInt() ?? 0;
        if (jpegPath.isEmpty || byteLength <= 0) {
          await _controller.runJavaScript(
            'window.__cgMediaCacheFinish && '
            'window.__cgMediaCacheFinish(${jsonEncode(requestId)}, false);',
          );
          return;
        }

        const chunkBytes = 307200;
        var offset = 0;
        while (offset < byteLength) {
          final sliceB64 = await _nativeThumbChannel.invokeMethod<String>(
            'readJpegChunk',
            <String, dynamic>{
              'jpegPath': jpegPath,
              'offset': offset,
              'length': chunkBytes,
            },
          );
          if (sliceB64 == null || sliceB64.isEmpty) break;
          if (!mounted) return;
          await _controller.runJavaScript(
            'window.__cgMediaCacheReceiveChunk && '
            'window.__cgMediaCacheReceiveChunk('
            '${jsonEncode(requestId)}, $offset, $byteLength, ${jsonEncode(sliceB64)});',
          );
          offset += chunkBytes;
        }

        if (!mounted) return;
        await _controller.runJavaScript(
          'window.__cgMediaCacheFinish && '
          'window.__cgMediaCacheFinish(${jsonEncode(requestId)}, true);',
        );
        return;
      }

      if (op == 'saveCachedJpeg') {
        final fileId = decoded['fileId']?.toString() ?? '';
        final base64Data = decoded['base64Data']?.toString();
        final transferId = decoded['transferId']?.toString();
        if (fileId.isEmpty) return;
        unawaited(
          _nativeThumbChannel.invokeMethod<bool>(
            'saveDiskCachedJpeg',
            <String, dynamic>{
              'fileId': fileId,
              if (base64Data != null && base64Data.isNotEmpty)
                'base64Data': base64Data,
              if (transferId != null && transferId.isNotEmpty)
                'transferId': transferId,
            },
          ),
        );
        return;
      }

      if (op == 'prefetchVideoHead') {
        final url = decoded['url']?.toString().trim() ?? '';
        final cacheKey = decoded['cacheKey']?.toString().trim() ?? '';
        final maxBytes = (decoded['maxBytes'] as num?)?.toInt() ?? 1048576;
        if (url.isEmpty || cacheKey.isEmpty) return;
        unawaited(
          _nativeThumbChannel.invokeMethod<bool>(
            'prefetchVideoHead',
            <String, dynamic>{
              'url': url,
              'cacheKey': cacheKey,
              'maxBytes': maxBytes,
            },
          ),
        );
        return;
      }

      if (op == 'extractThumb') {
        final reqId = decoded['requestId']?.toString() ?? '';
        final fileId = decoded['fileId']?.toString().trim() ?? '';
        final url = decoded['url']?.toString().trim() ?? '';
        final isVideo = decoded['isVideo'] == true;
        if (reqId.isEmpty || fileId.isEmpty || url.isEmpty) return;
        unawaited(
          _handleExtractThumbRequest(
            requestId: reqId,
            fileId: fileId,
            url: url,
            isVideo: isVideo,
          ),
        );
      }
    } catch (_) {
      if (mounted && requestId != null && requestId.isNotEmpty) {
        try {
          await _controller.runJavaScript(
            'window.__cgMediaCacheFinish && '
            'window.__cgMediaCacheFinish(${jsonEncode(requestId)}, false);',
          );
        } catch (_) {}
      }
    }
  }

  Future<void> _handleExtractThumbRequest({
    required String requestId,
    required String fileId,
    required String url,
    required bool isVideo,
  }) async {
    String? dataUrl;
    try {
      if (Platform.isAndroid) {
        String? b64Thumb;
        if (isVideo) {
          b64Thumb = await _nativeThumbChannel.invokeMethod<String>(
            'extractVideoThumbnail',
            <String, dynamic>{
              'url': url,
              'cacheKey': fileId,
            },
          );
        } else {
          // Check disk-cached 360px thumb first without network transfer
          b64Thumb = await _nativeThumbChannel.invokeMethod<String>(
            'decodePhotoThumb360',
            <String, dynamic>{'cacheKey': fileId},
          );
          if (b64Thumb == null || b64Thumb.isEmpty) {
            final httpClient = HttpClient();
            try {
              final uri = Uri.parse(url);
              final req = await httpClient.getUrl(uri);
              final headers = await _buildCloudGuardHeaders(url);
              headers.forEach((k, v) => req.headers.set(k, v));
              final resp = await req.close().timeout(const Duration(seconds: 12));
              if (resp.statusCode >= 200 && resp.statusCode < 300) {
                final builder = BytesBuilder(copy: false);
                var total = 0;
                const maxBytes = 28 * 1024 * 1024;
                await for (final chunk in resp) {
                  total += chunk.length;
                  if (total > maxBytes) {
                    throw StateError('Media too large for thumbnail decode');
                  }
                  builder.add(chunk);
                }
                final rawBytes = builder.takeBytes();
                if (rawBytes.isNotEmpty) {
                  final rawB64 = base64Encode(rawBytes);
                  b64Thumb = await _nativeThumbChannel.invokeMethod<String>(
                    'decodePhotoThumb360',
                    <String, dynamic>{
                      'cacheKey': fileId,
                      'base64Data': rawB64,
                    },
                  );
                }
              }
            } finally {
              httpClient.close(force: true);
            }
          }
        }
        if (b64Thumb != null && b64Thumb.isNotEmpty) {
          dataUrl = 'data:image/jpeg;base64,$b64Thumb';
        }
      }
    } catch (_) {
      dataUrl = null;
    }
    if (!mounted) return;
    try {
      await _controller.runJavaScript(
        'window.__cgReceiveGridThumb && '
        'window.__cgReceiveGridThumb(${jsonEncode(requestId)}, ${jsonEncode(fileId)}, ${jsonEncode(dataUrl)});',
      );
    } catch (_) {}
  }

  Future<NativeVideoSource> _resolveNativeVideoSource({
    required String url,
    required String title,
    required String fileId,
    bool useProxy = true,
  }) async {
    final headers = await _buildCloudGuardHeaders(url);
    final cacheKey = fileId.isNotEmpty
        ? fileId
        : Uri.parse(url).path.replaceAll(RegExp(r'[^a-zA-Z0-9._-]'), '_');
    var playbackUrl = url;
    var playbackHeaders = headers;
    if (useProxy && Platform.isAndroid) {
      try {
        final proxyUrl = await _nativeThumbChannel.invokeMethod<String>(
          'getCachedVideoProxyUrl',
          <String, dynamic>{
            'url': url,
            'cacheKey': cacheKey,
            'headers': headers,
          },
        );
        if (proxyUrl != null && proxyUrl.isNotEmpty) {
          playbackUrl = proxyUrl;
          playbackHeaders = headers;
        }
      } catch (_) {
        // Fall back cleanly to direct signed URL if loopback proxy fails.
      }
    }
    return NativeVideoSource(
      videoUrl: playbackUrl,
      title: title.isNotEmpty ? title : 'CloudGuard Video',
      httpHeaders: playbackHeaders,
      fileId: fileId,
    );
  }

  Future<NativeVideoSource?> _handleRetryFreshVideoSource(
    NativeVideoSource currentSource,
  ) async {
    final fileId = currentSource.fileId.trim();
    final cacheKey = fileId.isNotEmpty
        ? fileId
        : Uri.parse(currentSource.videoUrl)
            .path
            .replaceAll(RegExp(r'[^a-zA-Z0-9._-]'), '_');

    // 1. Evict any corrupted ExoPlayer cache or .part entry for this video
    if (Platform.isAndroid && cacheKey.isNotEmpty) {
      try {
        await _nativeThumbChannel.invokeMethod<bool>(
          'evictVideoCache',
          <String, dynamic>{'cacheKey': cacheKey},
        );
      } catch (_) {}
    }

    // 2. Request a fresh uncached signed URL via JS if we have a fileId
    var nextUrl = currentSource.videoUrl;
    if (fileId.isNotEmpty && mounted) {
      final reqId = 'vretry_${++_videoRetrySeq}';
      final completer = Completer<String?>();
      _videoRetryCompleters[reqId] = completer;
      try {
        await _controller.runJavaScript(
          'window.__cgRefreshVideoForRetry && '
          'window.__cgRefreshVideoForRetry(${jsonEncode(reqId)}, ${jsonEncode(fileId)});',
        );
        final fresh = await completer.future.timeout(
          const Duration(seconds: 8),
          onTimeout: () => null,
        );
        if (fresh != null && fresh.isNotEmpty) {
          nextUrl = fresh;
        }
      } catch (_) {
      } finally {
        _videoRetryCompleters.remove(reqId);
      }
    }

    // 3. Bypass loopback proxy on retry and pass fresh CDN signed URL + live browser headers
    if (nextUrl.isEmpty) return null;
    return _resolveNativeVideoSource(
      url: nextUrl,
      title: currentSource.title,
      fileId: fileId,
      useProxy: false,
    );
  }

  Future<void> _handleVideoNavChannelMessage(JavaScriptMessage message) async {
    try {
      final decoded = jsonDecode(message.message);
      if (decoded is! Map) return;
      final incomingUa = decoded['userAgent']?.toString().trim() ?? '';
      if (incomingUa.isNotEmpty) {
        _liveBrowserUserAgent = incomingUa;
      }
      final op = decoded['op']?.toString() ?? '';
      if (op == 'retryFreshUrl') {
        final reqId = decoded['requestId']?.toString() ?? '';
        final freshUrl = decoded['url']?.toString().trim() ?? '';
        final completer = _videoRetryCompleters.remove(reqId);
        if (completer != null && !completer.isCompleted) {
          completer.complete(freshUrl.isNotEmpty ? freshUrl : null);
        }
        return;
      }
      if (op == 'closeForPhoto') {
        _suppressCloseLightboxOnVideoExit = true;
        if (_isVideoOverlayOpen && mounted) {
          Navigator.of(context).pop();
        }
        return;
      }
      if (op == 'swapVideo') {
        final url = decoded['url']?.toString().trim() ?? '';
        final title = decoded['title']?.toString().trim() ?? 'CloudGuard Video';
        final rawFileId = decoded['fileId']?.toString().trim() ?? '';
        if (url.isEmpty || !mounted || !_isVideoOverlayOpen) return;
        final src = await _resolveNativeVideoSource(
          url: url,
          title: title,
          fileId: rawFileId,
        );
        if (!mounted || !_isVideoOverlayOpen) return;
        _videoSourceNotifier.value = src;
      }
    } catch (_) {}
  }

  Future<void> _hideWebVideoLaunchBackdrop() async {
    try {
      await _controller.runJavaScript(
        'window.__cgHideVideoLaunchBackdrop && window.__cgHideVideoLaunchBackdrop();',
      );
    } catch (_) {}
  }

  Future<void> _handleVideoChannelMessage(JavaScriptMessage message) async {
    if (_isVideoOverlayOpen || !mounted) return;
    try {
      final decoded = jsonDecode(message.message);
      if (decoded is! Map) {
        unawaited(_hideWebVideoLaunchBackdrop());
        return;
      }
      final incomingUa = decoded['userAgent']?.toString().trim() ?? '';
      if (incomingUa.isNotEmpty) {
        _liveBrowserUserAgent = incomingUa;
      }
      final url = decoded['url']?.toString().trim() ?? '';
      final title = decoded['title']?.toString().trim() ?? 'CloudGuard Video';
      final rawFileId = decoded['fileId']?.toString().trim() ?? '';
      if (url.isEmpty) {
        unawaited(_hideWebVideoLaunchBackdrop());
        return;
      }

      final src = await _resolveNativeVideoSource(
        url: url,
        title: title,
        fileId: rawFileId,
      );
      if (!mounted || _isVideoOverlayOpen) return;

      _suppressCloseLightboxOnVideoExit = false;
      _videoSourceNotifier.value = null;
      _isVideoOverlayOpen = true;
      await Navigator.of(context).push<void>(
        PageRouteBuilder<void>(
          opaque: true,
          transitionDuration: const Duration(milliseconds: 160),
          reverseTransitionDuration: const Duration(milliseconds: 140),
          pageBuilder: (routeContext, _, _) => NativeVideoOverlay(
            videoUrl: src.videoUrl,
            title: src.title,
            httpHeaders: src.httpHeaders,
            fileId: src.fileId,
            sourceListenable: _videoSourceNotifier,
            onRetryFreshSource: _handleRetryFreshVideoSource,
            onVideoSwipe: (dir) {
              unawaited(
                _controller.runJavaScript(
                  'window.__cgHandleVideoSwipe && window.__cgHandleVideoSwipe(${jsonEncode(dir)});',
                ),
              );
            },
            onClose: () => Navigator.of(routeContext).pop(),
          ),
          transitionsBuilder: (_, animation, _, child) => FadeTransition(
            opacity: animation,
            child: child,
          ),
        ),
      );

      if (_suppressCloseLightboxOnVideoExit) {
        _suppressCloseLightboxOnVideoExit = false;
      } else {
        await _closeWebLightbox();
      }
      await _hideWebVideoLaunchBackdrop();
    } catch (_) {
      // Ignore malformed video payload.
    } finally {
      if (mounted) {
        unawaited(_hideWebVideoLaunchBackdrop());
      }
      _isVideoOverlayOpen = false;
    }
  }

  Future<void> _handleGalleryNavChannelMessage(JavaScriptMessage message) async {
    try {
      final decoded = jsonDecode(message.message);
      if (decoded is! Map) return;
      final incomingUa = decoded['userAgent']?.toString().trim() ?? '';
      if (incomingUa.isNotEmpty) {
        _liveBrowserUserAgent = incomingUa;
      }
      final op = decoded['op']?.toString() ?? '';
      final reqId = decoded['requestId']?.toString() ?? '';
      if (reqId.isEmpty) return;

      if (op == 'accessResolved') {
        final completer = _galleryAccessCompleters.remove(reqId);
        if (completer != null && !completer.isCompleted) {
          completer.complete(Map<String, dynamic>.from(decoded));
        }
        return;
      }
      if (op == 'downloadUrlResolved') {
        final completer = _galleryDownloadCompleters.remove(reqId);
        if (completer != null && !completer.isCompleted) {
          completer.complete(Map<String, dynamic>.from(decoded));
        }
        return;
      }
      if (op == 'deleteResult') {
        final completer = _galleryDeleteCompleters.remove(reqId);
        if (completer != null && !completer.isCompleted) {
          completer.complete(decoded['ok'] == true);
        }
        return;
      }
      if (op == 'imageBytesResolved') {
        final completer = _galleryImageBytesCompleters.remove(reqId);
        if (completer != null && !completer.isCompleted) {
          completer.complete(Map<String, dynamic>.from(decoded));
        }
      }
    } catch (_) {}
  }

  Future<Map<String, dynamic>?> _resolveGalleryItemAccess(
    NativeMediaItem item, {
    bool forceFresh = false,
    String variant = 'full',
  }) async {
    if (item.id.isEmpty) return null;
    final cacheKey = '${item.id}:$variant';
    final nowMs = DateTime.now().millisecondsSinceEpoch;
    if (!forceFresh) {
      final cached = _galleryAccessCache[cacheKey];
      if (cached != null && cached.expiresAtMs - 60000 > nowMs) {
        return cached.payload;
      }
      _galleryAccessCache.remove(cacheKey);
      final inFlight = _inFlightAccessFetches[cacheKey];
      if (inFlight != null) return inFlight;
    } else {
      _galleryAccessCache.remove(cacheKey);
    }

    final future = () async {
      final reqId = 'gacc_${++_galleryReqSeq}_${DateTime.now().millisecondsSinceEpoch}';
      final completer = Completer<Map<String, dynamic>?>();
      _galleryAccessCompleters[reqId] = completer;
      try {
        await _controller.runJavaScript(
          'window.__cgResolveItemAccessForNative && '
          'window.__cgResolveItemAccessForNative('
          '${jsonEncode(reqId)}, ${jsonEncode(item.id)}, '
          '${item.isShared ? 'true' : 'false'}, ${forceFresh ? 'true' : 'false'});',
        );
        final res = await completer.future.timeout(
          const Duration(seconds: 10),
          onTimeout: () => null,
        );
        if (res != null) {
          final urlStr = res['accessUrl']?.toString().trim() ??
              res['url']?.toString().trim() ??
              '';
          final dlStr = res['downloadUrl']?.toString().trim() ?? '';
          if (urlStr.isNotEmpty || dlStr.isNotEmpty) {
            final expMs = DateTime.now().millisecondsSinceEpoch + 24 * 60 * 1000;
            _galleryAccessCache[cacheKey] = _CachedGalleryAccess(
              payload: res,
              expiresAtMs: expMs,
            );
            if (_galleryAccessCache.length > 250) {
              _galleryAccessCache.remove(_galleryAccessCache.keys.first);
            }
          }
        }
        return res;
      } catch (_) {
        return null;
      } finally {
        _galleryAccessCompleters.remove(reqId);
      }
    }();

    if (!forceFresh) {
      _inFlightAccessFetches[cacheKey] = future;
    }
    try {
      return await future;
    } finally {
      if (identical(_inFlightAccessFetches[cacheKey], future)) {
        _inFlightAccessFetches.remove(cacheKey);
      }
    }
  }

  bool _isHttpUrl(String? raw) {
    if (raw == null || raw.isEmpty) return false;
    final lower = raw.toLowerCase();
    return lower.startsWith('http://') || lower.startsWith('https://');
  }

  Future<String?> _tryResolveViaKotlinCache(
    String fileId,
    String candidateUrl, {
    String? authHeader,
  }) async {
    if (!Platform.isAndroid || !_isHttpUrl(candidateUrl)) return null;
    final headers = await _buildCloudGuardHeaders(
      candidateUrl,
      authHeader: authHeader,
    );
    return _nativeThumbChannel.invokeMethod<String>(
      'resolveCachedImageFile',
      <String, dynamic>{
        'fileId': fileId,
        'signedUrl': candidateUrl,
        'headers': headers,
      },
    );
  }

  Future<Map<String, dynamic>?> _resolveGalleryDownloadMap(
    NativeMediaItem item,
  ) async {
    if (item.id.isEmpty) return null;
    final reqId = 'gdl_${++_galleryReqSeq}_${DateTime.now().millisecondsSinceEpoch}';
    final completer = Completer<Map<String, dynamic>?>();
    _galleryDownloadCompleters[reqId] = completer;
    try {
      await _controller.runJavaScript(
        'window.__cgResolveDownloadUrlForNative && '
        'window.__cgResolveDownloadUrlForNative('
        '${jsonEncode(reqId)}, ${jsonEncode(item.id)}, '
        '${item.isShared ? 'true' : 'false'}, '
        '${jsonEncode(item.name)}, ${jsonEncode(item.mimeType)});',
      );
      return await completer.future.timeout(
        const Duration(seconds: 10),
        onTimeout: () => null,
      );
    } catch (_) {
      return null;
    } finally {
      _galleryDownloadCompleters.remove(reqId);
    }
  }

  Future<String?> _resolveGalleryImageFile(NativeMediaItem item) async {
    if (!Platform.isAndroid || item.id.isEmpty) return null;
    final existingJob = _inFlightImageFileJobs[item.id];
    if (existingJob != null) return existingJob;

    final job = () async {
      // 0. Check fast disk cache hit without waiting on WebView round-trips
      final cachedAccess = _galleryAccessCache['${item.id}:full']?.payload;
      final hintUrl = _isHttpUrl(item.accessUrl)
          ? item.accessUrl
          : (cachedAccess?['accessUrl']?.toString().trim() ?? '');
      final diskHit = await _nativeThumbChannel.invokeMethod<String>(
        'resolveCachedImageFile',
        <String, dynamic>{
          'fileId': item.id,
          'signedUrl': _isHttpUrl(hintUrl) ? hintUrl : '',
          'headers': _isHttpUrl(hintUrl)
              ? await _buildCloudGuardHeaders(
                  hintUrl,
                  authHeader: cachedAccess?['authHeader']?.toString().trim(),
                )
              : const <String, String>{},
        },
      );
      if (diskHit != null && diskHit.isNotEmpty) {
        return diskHit;
      }

      // 1. Resolve accessUrl + downloadUrl + JWT authHeader (hits Dart/JS URL cache when warm)
      final resolved = await _resolveGalleryItemAccess(
        item,
        forceFresh: false,
        variant: 'full',
      );
      final authHeader = resolved?['authHeader']?.toString().trim();
      final primaryUrl = resolved?['accessUrl']?.toString().trim() ??
          resolved?['url']?.toString().trim() ??
          '';
      final downloadUrl = resolved?['downloadUrl']?.toString().trim() ?? '';

      final tried = <String>{};
      for (final candidate in <String>[primaryUrl, downloadUrl]) {
        if (!_isHttpUrl(candidate) || !tried.add(candidate)) continue;
        final path = await _tryResolveViaKotlinCache(
          item.id,
          candidate,
          authHeader: authHeader,
        );
        if (path != null && path.isNotEmpty) return path;
      }

      // 2. Retry once with forceFresh + download-url endpoint
      final fresh = await _resolveGalleryItemAccess(
        item,
        forceFresh: true,
        variant: 'full',
      );
      final freshAuth = fresh?['authHeader']?.toString().trim() ?? authHeader;
      final freshAccess = fresh?['accessUrl']?.toString().trim() ??
          fresh?['url']?.toString().trim() ??
          '';
      final freshDl = fresh?['downloadUrl']?.toString().trim() ?? '';

      for (final candidate in <String>[freshAccess, freshDl]) {
        if (!_isHttpUrl(candidate) || !tried.add(candidate)) continue;
        final path = await _tryResolveViaKotlinCache(
          item.id,
          candidate,
          authHeader: freshAuth,
        );
        if (path != null && path.isNotEmpty) return path;
      }

      // 3. Fallback explicitly to __cgResolveDownloadUrlForNative
      final dlMap = await _resolveGalleryDownloadMap(item);
      final directDlUrl = dlMap?['url']?.toString().trim() ?? '';
      final dlAuth = dlMap?['authHeader']?.toString().trim() ?? freshAuth;
      if (_isHttpUrl(directDlUrl) && tried.add(directDlUrl)) {
        final path = await _tryResolveViaKotlinCache(
          item.id,
          directDlUrl,
          authHeader: dlAuth,
        );
        if (path != null && path.isNotEmpty) return path;
      }

      return null;
    }();

    _inFlightImageFileJobs[item.id] = job;
    try {
      return await job;
    } finally {
      if (identical(_inFlightImageFileJobs[item.id], job)) {
        _inFlightImageFileJobs.remove(item.id);
      }
    }
  }

  Future<NativeResolvedPhoto> _resolveGalleryPhotoFallback(
    NativeMediaItem item,
  ) async {
    final candidateUrls = <String>[];
    String? authHeader;

    void addUrl(String? u) {
      if (u != null && _isHttpUrl(u) && !candidateUrls.contains(u)) {
        candidateUrls.add(u);
      }
    }

    addUrl(item.accessUrl);
    final fresh = await _resolveGalleryItemAccess(item, forceFresh: true);
    authHeader = fresh?['authHeader']?.toString().trim();
    addUrl(fresh?['accessUrl']?.toString().trim());
    addUrl(fresh?['url']?.toString().trim());
    addUrl(fresh?['downloadUrl']?.toString().trim());

    final dlMap = await _resolveGalleryDownloadMap(item);
    final dlAuth = dlMap?['authHeader']?.toString().trim();
    if (dlAuth != null && dlAuth.isNotEmpty) {
      authHeader = dlAuth;
    }
    addUrl(dlMap?['url']?.toString().trim());

    // Fetch authenticated image bytes inside WebView JS and cache directly into Kotlin disk cache
    if (item.id.isNotEmpty) {
      final reqId = 'gbytes_${++_galleryReqSeq}_${DateTime.now().millisecondsSinceEpoch}';
      final completer = Completer<Map<String, dynamic>?>();
      _galleryImageBytesCompleters[reqId] = completer;
      try {
        await _controller.runJavaScript(
          'window.__cgFetchImageBase64ForNative && '
          'window.__cgFetchImageBase64ForNative('
          '${jsonEncode(reqId)}, ${jsonEncode(item.id)}, '
          '${jsonEncode(jsonEncode(candidateUrls))}, '
          '${item.isShared ? 'true' : 'false'});',
        );
        final res = await completer.future.timeout(
          const Duration(seconds: 15),
          onTimeout: () => null,
        );
        final b64 = res?['base64']?.toString() ?? '';
        if (b64.isNotEmpty) {
          final bytes = base64Decode(b64);
          String? savedPath;
          if (Platform.isAndroid && bytes.isNotEmpty) {
            savedPath = await _nativeThumbChannel.invokeMethod<String>(
              'saveDiskCachedJpegBuffer',
              <String, dynamic>{
                'fileId': item.id,
                'bytes': bytes,
              },
            );
          }
          if (savedPath != null && savedPath.isNotEmpty) {
            return NativeResolvedPhoto(localFilePath: savedPath);
          }
          if (bytes.isNotEmpty) {
            return NativeResolvedPhoto(memoryBytes: bytes);
          }
        }
      } catch (err) {
        debugPrint('[CloudGuardGallery] WebView bytes fallback error for ${item.id}: $err');
      } finally {
        _galleryImageBytesCompleters.remove(reqId);
      }
    }

    if (candidateUrls.isNotEmpty) {
      final bestUrl = candidateUrls.first;
      final netHeaders = await _buildCloudGuardHeaders(
        bestUrl,
        authHeader: authHeader,
      );
      return NativeResolvedPhoto(
        networkUrl: bestUrl,
        networkHeaders: netHeaders,
        errorDetail: 'Disk cache & WebView bytes fallback did not produce a local file',
      );
    }

    return const NativeResolvedPhoto(
      errorDetail: 'No signed access or download URL could be resolved',
    );
  }

  Future<NativeVideoSource?> _resolveGalleryVideoSource(
    NativeMediaItem item, {
    bool forceFresh = false,
  }) async {
    var url = (!forceFresh && item.accessUrl.isNotEmpty) ? item.accessUrl : '';
    if (url.isEmpty) {
      final resolved = await _resolveGalleryItemAccess(item, forceFresh: forceFresh);
      url = resolved?['accessUrl']?.toString().trim() ?? '';
    }
    if (url.isEmpty) return null;
    return _resolveNativeVideoSource(
      url: url,
      title: item.name,
      fileId: item.id,
      useProxy: !forceFresh,
    );
  }

  Future<void> _downloadGalleryItem(NativeMediaItem item) async {
    String? dlUrl;
    String? authHeader;
    var fileName = item.name;
    var mimeType = item.mimeType;

    if (item.id.isNotEmpty) {
      final reqId = 'gdl_${++_galleryReqSeq}_${DateTime.now().millisecondsSinceEpoch}';
      final completer = Completer<Map<String, dynamic>?>();
      _galleryDownloadCompleters[reqId] = completer;
      try {
        await _controller.runJavaScript(
          'window.__cgResolveDownloadUrlForNative && '
          'window.__cgResolveDownloadUrlForNative('
          '${jsonEncode(reqId)}, ${jsonEncode(item.id)}, '
          '${item.isShared ? 'true' : 'false'}, '
          '${jsonEncode(item.name)}, ${jsonEncode(item.mimeType)});',
        );
        final resolved = await completer.future.timeout(
          const Duration(seconds: 10),
          onTimeout: () => null,
        );
        if (resolved != null) {
          final u = resolved['url']?.toString().trim();
          if (u != null && u.isNotEmpty) dlUrl = u;
          final a = resolved['authHeader']?.toString().trim();
          if (a != null && a.isNotEmpty) authHeader = a;
          final fn = resolved['fileName']?.toString().trim();
          if (fn != null && fn.isNotEmpty) fileName = fn;
          final mt = resolved['mimeType']?.toString().trim();
          if (mt != null && mt.isNotEmpty) mimeType = mt;
        }
      } catch (_) {
      } finally {
        _galleryDownloadCompleters.remove(reqId);
      }
    }

    if ((dlUrl == null || dlUrl.isEmpty) && item.accessUrl.isNotEmpty) {
      dlUrl = item.accessUrl;
    }
    if (dlUrl == null || dlUrl.isEmpty) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Unable to resolve download URL.'),
            backgroundColor: Color(0xFFB91C1C),
          ),
        );
      }
      return;
    }

    await _downloadUrlAndSave(
      dlUrl,
      fileName,
      authHeader: authHeader,
      mimeType: mimeType,
      totalSizeHint: item.size,
      fileId: item.id,
      isShared: item.isShared,
    );
  }

  Future<bool> _deleteGalleryItem(NativeMediaItem item) async {
    if (item.id.isEmpty || item.isShared) return false;
    final reqId = 'gdel_${++_galleryReqSeq}_${DateTime.now().millisecondsSinceEpoch}';
    final completer = Completer<bool>();
    _galleryDeleteCompleters[reqId] = completer;
    try {
      await _controller.runJavaScript(
        'window.__cgDeleteFileFromNative && '
        'window.__cgDeleteFileFromNative(${jsonEncode(reqId)}, ${jsonEncode(item.id)});',
      );
      return await completer.future.timeout(
        const Duration(seconds: 12),
        onTimeout: () => false,
      );
    } catch (_) {
      return false;
    } finally {
      _galleryDeleteCompleters.remove(reqId);
    }
  }

  Future<void> _handleGalleryChannelMessage(JavaScriptMessage message) async {
    if (_isGalleryOverlayOpen || _isVideoOverlayOpen || !mounted) return;
    try {
      final decoded = jsonDecode(message.message);
      if (decoded is! Map) return;
      final op = decoded['op']?.toString() ?? '';
      if (op != 'openGallery') return;

      final incomingUa = decoded['userAgent']?.toString().trim() ?? '';
      if (incomingUa.isNotEmpty) {
        _liveBrowserUserAgent = incomingUa;
      }

      final rawItems = decoded['items'];
      if (rawItems is! List || rawItems.isEmpty) return;

      final items = rawItems
          .whereType<Map>()
          .map((m) => NativeMediaItem.fromJson(Map<String, dynamic>.from(m)))
          .toList();
      if (items.isEmpty) return;

      final rawIdx = decoded['startIndex'];
      final startIndex = rawIdx is num
          ? rawIdx.toInt().clamp(0, items.length - 1)
          : 0;

      if (_appCacheDirPath == null) {
        await _initAppCacheDirPath();
      }
      if (!mounted) return;

      _isGalleryOverlayOpen = true;
      await Navigator.of(context).push<void>(
        PageRouteBuilder<void>(
          opaque: false,
          barrierColor: Colors.transparent,
          transitionDuration: const Duration(milliseconds: 160),
          reverseTransitionDuration: const Duration(milliseconds: 140),
          pageBuilder: (routeContext, _, _) => NativeMediaGalleryOverlay(
            items: items,
            initialIndex: startIndex,
            appCacheDirPath: _appCacheDirPath,
            resolveImageFile: _resolveGalleryImageFile,
            resolvePhotoFallback: _resolveGalleryPhotoFallback,
            resolveVideoSource: _resolveGalleryVideoSource,
            resolveHeaders: (url) => _buildCloudGuardHeaders(url),
            onDownload: _downloadGalleryItem,
            onDelete: _deleteGalleryItem,
            onClose: () => Navigator.of(routeContext).pop(),
          ),
          transitionsBuilder: (_, animation, _, child) => FadeTransition(
            opacity: animation,
            child: child,
          ),
        ),
      );
    } catch (_) {
    } finally {
      _isGalleryOverlayOpen = false;
      if (mounted) {
        unawaited(
          _controller.runJavaScript(
            'window.__cgGalleryClosedFromNative && window.__cgGalleryClosedFromNative();',
          ),
        );
      }
    }
  }

  Future<void> _closeWebLightbox() async {
    try {
      await _controller.runJavaScript('''
(function() {
  var btn = document.querySelector('button[aria-label="Close preview"], button[aria-label="Close"]');
  if (btn) {
    btn.click();
    return;
  }
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
})();
''');
    } catch (_) {
      // Ignore if WebView is navigating or unmounted.
    }
  }

  Future<Map<String, String>> _buildCloudGuardHeaders(
    String targetUrl, {
    String? authHeader,
  }) async {
    final headers = <String, String>{};
    if (authHeader != null && authHeader.isNotEmpty) {
      headers['Authorization'] = authHeader;
    }
    try {
      headers['User-Agent'] = _liveBrowserUserAgent;
      final uri = Uri.parse(targetUrl);
      if (!uri.host.toLowerCase().endsWith('cloudguard.site')) {
        return headers;
      }
      headers['Referer'] = 'https://cloudguard.site/';
      headers['Origin'] = 'https://cloudguard.site';
      final cookies = await WebViewCookieManager().getCookies(domain: uri);
      if (cookies.isNotEmpty) {
        headers['Cookie'] =
            cookies.map((c) => '${c.name}=${c.value}').join('; ');
      }
    } catch (_) {}
    return headers;
  }

  Future<void> _handleThumbChannelMessage(JavaScriptMessage message) async {
    try {
      final decoded = jsonDecode(message.message);
      if (decoded is! Map) return;
      final fileName = decoded['fileName']?.toString();
      final mimeType = decoded['mimeType']?.toString();
      if (fileName == null || fileName.isEmpty) return;

      final dataUrl = await _resolveNativeThumbnail(fileName, mimeType);
      if (dataUrl == null || dataUrl.isEmpty || !mounted) return;

      await _controller.runJavaScript(
        'window.__cgReceiveNativeThumb && '
        'window.__cgReceiveNativeThumb(${jsonEncode(fileName)}, ${jsonEncode(dataUrl)});',
      );
    } catch (_) {
      // Ignore transient WebView JS evaluation failures.
    }
  }

  Future<String?> _resolveNativeThumbnail(
    String fileName,
    String? mimeType,
  ) async {
    if (!Platform.isAndroid) return null;

    final cached = _nativeThumbCache[fileName];
    if (cached != null) return cached;

    final existingJob = _inFlightThumbJobs[fileName];
    if (existingJob != null) return existingJob;

    final entry = _pickedFilesByName[fileName];
    if (entry == null) return null;

    final effectiveMime =
        (mimeType != null && mimeType.isNotEmpty) ? mimeType : entry.mimeType;

    final job = () async {
      try {
        final result = await _nativeThumbChannel.invokeMethod<String>(
          'generateThumbnail',
          <String, dynamic>{
            'filePath': entry.pathOrUri,
            'mimeType': effectiveMime,
          },
        );
        if (result != null && result.isNotEmpty) {
          _nativeThumbCache[fileName] = result;
          if (_nativeThumbCache.length > 60) {
            _nativeThumbCache.remove(_nativeThumbCache.keys.first);
          }
          if (mounted) {
            try {
              await _controller.runJavaScript(
                'window.__cgReceiveNativeThumb && '
                'window.__cgReceiveNativeThumb(${jsonEncode(fileName)}, ${jsonEncode(result)});',
              );
            } catch (_) {}
          }
        }
        return result;
      } catch (_) {
        return null;
      } finally {
        _inFlightThumbJobs.remove(fileName);
      }
    }();

    _inFlightThumbJobs[fileName] = job;
    return job;
  }

  String? _inferMediaMime(String fileName) {
    final dotIdx = fileName.lastIndexOf('.');
    if (dotIdx == -1 || dotIdx == fileName.length - 1) return null;
    final ext = fileName.substring(dotIdx + 1).toLowerCase();
    const map = <String, String>{
      'jpg': 'image/jpeg',
      'jpeg': 'image/jpeg',
      'png': 'image/png',
      'webp': 'image/webp',
      'gif': 'image/gif',
      'bmp': 'image/bmp',
      'heic': 'image/heic',
      'heif': 'image/heif',
      'avif': 'image/avif',
      'pdf': 'application/pdf',
      'zip': 'application/zip',
      'mp4': 'video/mp4',
      'mov': 'video/quicktime',
      'webm': 'video/webm',
      'mkv': 'video/x-matroska',
      'avi': 'video/x-msvideo',
      'm4v': 'video/x-m4v',
      '3gp': 'video/3gpp',
    };
    return map[ext];
  }

  Future<void> _emitHeaderDownloadEvent({
    required String id,
    required String name,
    required int size,
    required double progress,
    required int loaded,
    required int total,
    required String status,
    double speedBps = 0,
  }) async {
    if (!mounted) return;
    try {
      final payload = jsonEncode(<String, dynamic>{
        'id': id,
        'name': name,
        'size': size,
        'progress': progress,
        'loaded': loaded,
        'total': total,
        'status': status,
        'speedBps': speedBps,
      });
      await _controller.runJavaScript(
        'window.__cgNotifyHeaderDownload && window.__cgNotifyHeaderDownload($payload);',
      );
    } catch (_) {}
  }

  Future<void> _handleDownloadChannelMessage(JavaScriptMessage message) async {
    String? blobDlId;
    String? blobDlName;
    int blobDlSize = 0;
    try {
      final decoded = jsonDecode(message.message);
      if (decoded is! Map) return;

      final rawFileName = decoded['fileName']?.toString() ?? 'cloudguard_file';
      final base64Payload = decoded['base64']?.toString();
      final downloadUrl = decoded['url']?.toString();
      final authHeader = decoded['authHeader']?.toString();
      final mimeType = decoded['mimeType']?.toString();

      if (base64Payload != null && base64Payload.isNotEmpty) {
        final commaIdx = base64Payload.indexOf(',');
        final cleanBase64 = commaIdx != -1
            ? base64Payload.substring(commaIdx + 1)
            : base64Payload;
        final bytes = base64Decode(cleanBase64);
        blobDlId = 'dl_${DateTime.now().microsecondsSinceEpoch}';
        blobDlName = _sanitizeFileName(rawFileName);
        blobDlSize = bytes.length;

        unawaited(
          _emitHeaderDownloadEvent(
            id: blobDlId,
            name: blobDlName,
            size: blobDlSize,
            progress: 25,
            loaded: (blobDlSize * 0.25).round(),
            total: blobDlSize,
            status: 'started',
          ),
        );

        final tempPath = await _buildTempFilePath(rawFileName);
        final tempFile = File(tempPath);
        await tempFile.writeAsBytes(bytes, flush: true);

        await _persistTempFileToCloudGuard(
          tempFilePath: tempFile.path,
          rawFileName: rawFileName,
          mimeType: mimeType,
        );

        unawaited(
          _emitHeaderDownloadEvent(
            id: blobDlId,
            name: blobDlName,
            size: blobDlSize,
            progress: 100,
            loaded: blobDlSize,
            total: blobDlSize,
            status: 'completed',
          ),
        );
        return;
      }

      if (downloadUrl != null && downloadUrl.isNotEmpty) {
        await _downloadUrlAndSave(
          downloadUrl,
          rawFileName,
          authHeader: authHeader,
          mimeType: mimeType,
        );
      }
    } catch (_) {
      if (blobDlId != null && blobDlName != null) {
        unawaited(
          _emitHeaderDownloadEvent(
            id: blobDlId,
            name: blobDlName,
            size: blobDlSize,
            progress: 0,
            loaded: 0,
            total: blobDlSize,
            status: 'failed',
          ),
        );
      }
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Failed to save downloaded file.'),
            backgroundColor: Color(0xFFB91C1C),
          ),
        );
      }
    }
  }

  Future<void> _handleDownloadCancelChannelMessage(
    JavaScriptMessage message,
  ) async {
    try {
      final decoded = jsonDecode(message.message);
      if (decoded is! Map) return;
      final dlId = decoded['id']?.toString().trim() ?? '';
      final nativeIdRaw = decoded['nativeDownloadId'];
      if (dlId.isNotEmpty) {
        _cancelledDownloadIds.add(dlId);
        if (Platform.isAndroid && _bgDownloadActiveIds.containsKey(dlId)) {
          unawaited(_backgroundTransferService.cancelTransfer(dlId));
        }
        final client = _activeDownloadClients.remove(dlId);
        if (client != null) {
          try {
            client.close(force: true);
          } catch (_) {}
        }
      }
      if (Platform.isAndroid && nativeIdRaw is num && nativeIdRaw.toInt() > 0) {
        await _downloadsChannel.invokeMethod<bool>(
          'cancelNativeDownload',
          <String, dynamic>{'downloadId': nativeIdRaw.toInt()},
        );
      }
    } catch (_) {}
  }

  Future<bool> _shouldRouteWebPickToBackgroundService() async {
    try {
      final urlStr = await _controller.currentUrl();
      if (urlStr == null) return false;
      final uri = Uri.tryParse(urlStr);
      if (uri == null) return false;
      final path = uri.path;
      final isVaultRoute =
          path == '/dashboard' || path.startsWith('/dashboard/photos');
      if (!isVaultRoute) return false;
      if ((uri.queryParameters['view'] ?? '') == 'settings') return false;
      final creds = await _backgroundTransferService.resolveAuthCredentials();
      return (creds['authCookie']?.isNotEmpty == true) ||
          (creds['authToken']?.isNotEmpty == true);
    } catch (_) {
      return false;
    }
  }

  Future<void> _emitHeaderUploadEvent({
    required String id,
    required String name,
    required int size,
    required double progress,
    required int loaded,
    required int total,
    required String status,
    String stage = '',
    double speedBps = 0,
    String? error,
    bool isMalicious = false,
  }) async {
    if (!mounted) return;
    try {
      final payload = jsonEncode(<String, dynamic>{
        'id': id,
        'name': name,
        'size': size,
        'progress': progress,
        'loaded': loaded,
        'total': total,
        'status': status,
        'stage': stage.isNotEmpty ? stage : status,
        'speedBps': speedBps,
        'error': ?error,
        'isMalicious': isMalicious,
      });
      await _controller.runJavaScript(
        'window.__cgNotifyHeaderUpload && window.__cgNotifyHeaderUpload($payload);',
      );
    } catch (_) {}
  }

  Future<void> _handleUploadCancelChannelMessage(
    JavaScriptMessage message,
  ) async {
    try {
      final decoded = jsonDecode(message.message);
      if (decoded is! Map) return;
      final jobId = decoded['jobId']?.toString().trim() ?? '';
      if (jobId.isNotEmpty && Platform.isAndroid) {
        _webBgUploadIds.remove(jobId);
        await _backgroundTransferService.cancelTransfer(jobId);
      }
    } catch (_) {}
  }

  Future<void> _syncActiveTransfersToHeader() async {
    try {
      final snapshot = await _backgroundTransferService.getActiveTransfers();
      for (final ev in snapshot) {
        if (ev.kind == 'upload') {
          await _emitHeaderUploadEvent(
            id: ev.jobId,
            name: _sanitizeFileName(ev.name),
            size: ev.totalBytes,
            progress: ev.progress,
            loaded: ev.bytesTransferred,
            total: ev.totalBytes,
            status: ev.status,
            stage: ev.stage,
            speedBps: ev.speedBps,
            error: ev.error,
            isMalicious: ev.isMalicious,
          );
        } else if (ev.kind == 'download') {
          await _emitHeaderDownloadEvent(
            id: ev.jobId,
            name: _sanitizeFileName(ev.name),
            size: ev.totalBytes,
            progress: ev.progress,
            loaded: ev.bytesTransferred,
            total: ev.totalBytes,
            status: ev.status == 'active'
                ? 'progress'
                : (ev.status == 'queued'
                    ? 'started'
                    : (ev.status == 'error' ? 'failed' : ev.status)),
            speedBps: ev.speedBps,
          );
        }
      }
    } catch (_) {}
  }

  void _onBackgroundTransferEvent(BackgroundTransferEvent ev) {
    if (!mounted) return;
    if (ev.kind == 'download') {
      if (ev.status == 'queued' || ev.status == 'active') {
        _bgDownloadActiveIds[ev.jobId] = true;
        unawaited(
          _emitHeaderDownloadEvent(
            id: ev.jobId,
            name: _sanitizeFileName(ev.name),
            size: ev.totalBytes > 0 ? ev.totalBytes : ev.bytesTransferred,
            progress: ev.progress.clamp(1.0, 99.0),
            loaded: ev.bytesTransferred,
            total: ev.totalBytes,
            status: ev.status == 'queued' ? 'started' : 'progress',
            speedBps: ev.speedBps,
          ),
        );
      } else if (ev.status == 'completed') {
        _bgDownloadActiveIds.remove(ev.jobId);
        final safeName = _sanitizeFileName(ev.name);
        final finalSize =
            ev.totalBytes > 0 ? ev.totalBytes : ev.bytesTransferred;
        unawaited(
          _emitHeaderDownloadEvent(
            id: ev.jobId,
            name: safeName,
            size: finalSize,
            progress: 100,
            loaded: finalSize,
            total: finalSize,
            status: 'completed',
          ),
        );
        final savedUri = ev.savedUri;
        final label = ev.displayPath?.isNotEmpty == true
            ? 'Saved to ${ev.displayPath}'
            : 'Saved to Downloads/CloudGuard/$safeName';
        _showSavedSnackBar(
          label: label,
          onOpen: (savedUri == null || savedUri.isEmpty)
              ? null
              : () async {
                  final opened = await _downloadsChannel.invokeMethod<bool>(
                    'openSavedFile',
                    <String, dynamic>{
                      'uri': savedUri,
                      'mimeType': ev.mimeType,
                    },
                  );
                  if (opened != true) {
                    await SharePlus.instance.share(
                      ShareParams(text: 'Downloads/CloudGuard/$safeName'),
                    );
                  }
                },
        );
      } else if (ev.status == 'cancelled') {
        _bgDownloadActiveIds.remove(ev.jobId);
        unawaited(
          _emitHeaderDownloadEvent(
            id: ev.jobId,
            name: _sanitizeFileName(ev.name),
            size: ev.totalBytes,
            progress: 0,
            loaded: ev.bytesTransferred,
            total: ev.totalBytes,
            status: 'cancelled',
          ),
        );
      } else if (ev.status == 'error' || ev.status == 'paused') {
        _bgDownloadActiveIds.remove(ev.jobId);
        unawaited(
          _emitHeaderDownloadEvent(
            id: ev.jobId,
            name: _sanitizeFileName(ev.name),
            size: ev.totalBytes,
            progress: 0,
            loaded: ev.bytesTransferred,
            total: ev.totalBytes,
            status: 'failed',
          ),
        );
        if (ev.error != null && ev.error!.isNotEmpty) {
          ScaffoldMessenger.of(context)
            ..hideCurrentSnackBar()
            ..showSnackBar(
              SnackBar(
                content: Text(ev.error!, style: const TextStyle(color: Colors.white)),
                backgroundColor: const Color(0xFFB91C1C),
                behavior: SnackBarBehavior.floating,
              ),
            );
        }
      }
      return;
    }

    if (ev.kind == 'upload') {
      final safeName = _sanitizeFileName(ev.name);
      final totalSz = ev.totalBytes > 0 ? ev.totalBytes : ev.bytesTransferred;
      final uiStatus = ev.status == 'cancelled'
          ? 'canceled'
          : (ev.status == 'queued' ? 'uploading' : ev.status);
      final uiStage = ev.stage.isNotEmpty
          ? ev.stage
          : (ev.status == 'queued' ? 'preparing' : 'uploading');

      unawaited(
        _emitHeaderUploadEvent(
          id: ev.jobId,
          name: safeName,
          size: totalSz,
          progress: ev.isTerminal
              ? (ev.status == 'completed' ? 100 : 0)
              : ev.progress.clamp(1.0, 99.0),
          loaded: ev.bytesTransferred,
          total: totalSz,
          status: uiStatus,
          stage: uiStage,
          speedBps: ev.speedBps,
          error: ev.error,
          isMalicious: ev.isMalicious,
        ),
      );

      if (!ev.isTerminal) return;

      final wasWebPick = _webBgUploadIds.remove(ev.jobId);
      if (ev.status == 'completed') {
        final folderJson = jsonEncode(ev.folderId);
        unawaited(
          _controller.runJavaScript(
            'try {'
            '  window.dispatchEvent(new CustomEvent("cloudguard:storage-updated"));'
            '  window.dispatchEvent(new CustomEvent("cloudguard:files-updated", { detail: { folderId: $folderJson } }));'
            '  window.dispatchEvent(new CustomEvent("cloudguard:refresh-files"));'
            '} catch(_) {}',
          ),
        );
        if (wasWebPick && _webBgUploadIds.isEmpty) {
          ScaffoldMessenger.of(context)
            ..hideCurrentSnackBar()
            ..showSnackBar(
              SnackBar(
                content: Text(
                  'Uploaded $safeName to CloudGuard',
                  style: const TextStyle(color: Colors.white),
                ),
                backgroundColor: const Color(0xFF065F46),
                behavior: SnackBarBehavior.floating,
              ),
            );
        }
      } else if (wasWebPick && ev.status == 'error') {
        ScaffoldMessenger.of(context)
          ..hideCurrentSnackBar()
          ..showSnackBar(
            SnackBar(
              content: Text(
                ev.error ?? 'Upload failed for $safeName',
                style: const TextStyle(color: Colors.white),
              ),
              backgroundColor: const Color(0xFF991B1B),
              behavior: SnackBarBehavior.floating,
            ),
          );
      }
    }
  }

  Future<void> _downloadUrlAndSave(
    String url,
    String rawFileName, {
    String? authHeader,
    String? mimeType,
    int totalSizeHint = 0,
    String? fileId,
    bool isShared = false,
  }) async {
    final dlId = 'dl_${DateTime.now().microsecondsSinceEpoch}';
    var effectiveName = _sanitizeFileName(rawFileName);
    var totalBytes = totalSizeHint > 0 ? totalSizeHint : 0;

    if (Platform.isAndroid) {
      _bgDownloadActiveIds[dlId] = true;
      await _backgroundTransferService.enqueueBackgroundDownload(
        id: dlId,
        url: url,
        fileId: fileId,
        isShared: isShared,
        name: effectiveName,
        mimeType: mimeType,
        totalSizeHint: totalBytes,
        authHeaderOverride: authHeader,
      );
      return;
    }

    var receivedBytes = 0;

    final httpClient = HttpClient();
    _activeDownloadClients[dlId] = httpClient;
    IOSink? sink;
    File? tempFile;
    try {
      unawaited(
        _emitHeaderDownloadEvent(
          id: dlId,
          name: effectiveName,
          size: totalBytes,
          progress: 0,
          loaded: 0,
          total: totalBytes,
          status: 'started',
        ),
      );

      if (_cancelledDownloadIds.contains(dlId)) {
        return;
      }

      final uri = Uri.parse(url);
      final request = await httpClient.getUrl(uri);
      final headers = await _buildCloudGuardHeaders(url, authHeader: authHeader);
      headers.forEach((k, v) => request.headers.set(k, v));

      final response = await request.close();
      if (_cancelledDownloadIds.contains(dlId)) {
        await response.drain<void>();
        return;
      }
      if (response.statusCode < 200 || response.statusCode >= 300) {
        await response.drain<void>();
        throw HttpException('Download failed with HTTP ${response.statusCode}');
      }

      final respContentType =
          response.headers.contentType?.mimeType ?? mimeType;
      final headerName = _extractFileNameFromDisposition(
        response.headers.value('content-disposition'),
      );
      effectiveName = headerName ?? rawFileName;
      if (respContentType == 'application/pdf' &&
          !effectiveName.toLowerCase().endsWith('.pdf')) {
        effectiveName = '$effectiveName.pdf';
      }
      final safeDisplayName = _sanitizeFileName(effectiveName);
      if (response.contentLength > 0) {
        totalBytes = response.contentLength;
      }

      final tempPath = await _buildTempFilePath(effectiveName);
      tempFile = File(tempPath);
      sink = tempFile.openWrite();

      var lastEmitAt = DateTime.now();
      var lastSpeedAt = DateTime.now();
      var lastSpeedBytes = 0;
      double smoothedSpeedBps = 0;
      var lastEmitPct = -1;
      await for (final chunk in response) {
        if (_cancelledDownloadIds.contains(dlId)) {
          break;
        }
        sink.add(chunk);
        receivedBytes += chunk.length;
        final now = DateTime.now();
        final speedElapsedMs = now.difference(lastSpeedAt).inMilliseconds;
        if (speedElapsedMs >= 250) {
          final dtSec = speedElapsedMs / 1000.0;
          final deltaBytes = receivedBytes - lastSpeedBytes;
          if (deltaBytes >= 0 && dtSec > 0) {
            final instantBps = deltaBytes / dtSec;
            smoothedSpeedBps = smoothedSpeedBps > 0
                ? (0.6 * smoothedSpeedBps + 0.4 * instantBps)
                : instantBps;
          }
          lastSpeedAt = now;
          lastSpeedBytes = receivedBytes;
        }
        final double pct = totalBytes > 0
            ? ((receivedBytes / totalBytes) * 95.0).clamp(1.0, 95.0)
            : 50.0;
        if (now.difference(lastEmitAt).inMilliseconds >= 250 ||
            (pct.round() - lastEmitPct).abs() >= 4) {
          lastEmitAt = now;
          lastEmitPct = pct.round();
          if (_cancelledDownloadIds.contains(dlId)) {
            break;
          }
          unawaited(
            _emitHeaderDownloadEvent(
              id: dlId,
              name: safeDisplayName,
              size: totalBytes > 0 ? totalBytes : receivedBytes,
              progress: pct,
              loaded: receivedBytes,
              total: totalBytes,
              status: 'progress',
              speedBps: smoothedSpeedBps,
            ),
          );
        }
      }

      if (_cancelledDownloadIds.contains(dlId)) {
        await sink.close();
        sink = null;
        if (await tempFile.exists()) {
          await tempFile.delete();
        }
        return;
      }

      await sink.flush();
      await sink.close();
      sink = null;

      if (_cancelledDownloadIds.contains(dlId)) {
        if (await tempFile.exists()) {
          await tempFile.delete();
        }
        return;
      }

      await _persistTempFileToCloudGuard(
        tempFilePath: tempFile.path,
        rawFileName: effectiveName,
        mimeType: respContentType,
      );

      final finalSize = totalBytes > 0 ? totalBytes : receivedBytes;
      unawaited(
        _emitHeaderDownloadEvent(
          id: dlId,
          name: safeDisplayName,
          size: finalSize,
          progress: 100,
          loaded: finalSize,
          total: finalSize,
          status: 'completed',
        ),
      );
    } catch (_) {
      try {
        await sink?.close();
      } catch (_) {}
      sink = null;
      final partial = tempFile;
      if (partial != null) {
        try {
          if (await partial.exists()) {
            await partial.delete();
          }
        } catch (_) {}
      }
      final wasCancelled = _cancelledDownloadIds.contains(dlId);
      if (!wasCancelled) {
        unawaited(
          _emitHeaderDownloadEvent(
            id: dlId,
            name: _sanitizeFileName(effectiveName),
            size: totalBytes,
            progress: 0,
            loaded: receivedBytes,
            total: totalBytes,
            status: 'failed',
          ),
        );
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(
              content: Text('Unable to download file.'),
              backgroundColor: Color(0xFFB91C1C),
            ),
          );
        }
      }
    } finally {
      _activeDownloadClients.remove(dlId);
      _cancelledDownloadIds.remove(dlId);
      httpClient.close(force: true);
    }
  }

  Future<void> _persistTempFileToCloudGuard({
    required String tempFilePath,
    required String rawFileName,
    String? mimeType,
  }) async {
    final safeName = _sanitizeFileName(rawFileName);
    final resolvedMime =
        (mimeType != null && mimeType.isNotEmpty)
            ? mimeType
            : (_inferMediaMime(safeName) ?? 'application/octet-stream');

    if (Platform.isAndroid) {
      final result = await _downloadsChannel.invokeMapMethod<String, dynamic>(
        'saveToCloudGuardFolder',
        <String, dynamic>{
          'fileName': safeName,
          'mimeType': resolvedMime,
          'tempFilePath': tempFilePath,
        },
      );
      unawaited(File(tempFilePath).delete().catchError((_) => File(tempFilePath)));

      final savedUri = result?['uri']?.toString();
      final savedMime = result?['mimeType']?.toString() ?? resolvedMime;
      if (!mounted) return;

      _showSavedSnackBar(
        label: 'Saved to Downloads/CloudGuard/$safeName',
        onOpen: savedUri == null
            ? null
            : () async {
                final opened = await _downloadsChannel.invokeMethod<bool>(
                  'openSavedFile',
                  <String, dynamic>{
                    'uri': savedUri,
                    'mimeType': savedMime,
                  },
                );
                if (opened != true) {
                  await SharePlus.instance.share(
                    ShareParams(text: 'Downloads/CloudGuard/$safeName'),
                  );
                }
              },
      );
      return;
    }

    // iOS & Desktop fallback: ApplicationDocumentsDirectory/CloudGuard
    final docsDir = await getApplicationDocumentsDirectory();
    final cloudGuardDir =
        Directory('${docsDir.path}${Platform.pathSeparator}CloudGuard');
    if (!await cloudGuardDir.exists()) {
      await cloudGuardDir.create(recursive: true);
    }
    final destFile = _resolveUniqueLocalFile(cloudGuardDir, safeName);
    await File(tempFilePath).copy(destFile.path);
    unawaited(File(tempFilePath).delete().catchError((_) => File(tempFilePath)));

    if (!mounted) return;
    _showSavedSnackBar(
      label: 'Saved to CloudGuard/${destFile.uri.pathSegments.last}',
      onOpen: () async {
        await SharePlus.instance.share(
          ShareParams(files: <XFile>[XFile(destFile.path)]),
        );
      },
    );
  }

  File _resolveUniqueLocalFile(Directory dir, String fileName) {
    var candidate = File('${dir.path}${Platform.pathSeparator}$fileName');
    if (!candidate.existsSync()) return candidate;
    final dot = fileName.lastIndexOf('.');
    final base = dot > 0 ? fileName.substring(0, dot) : fileName;
    final ext = dot > 0 ? fileName.substring(dot) : '';
    var i = 1;
    while (candidate.existsSync() && i < 1000) {
      candidate = File('${dir.path}${Platform.pathSeparator}$base ($i)$ext');
      i++;
    }
    return candidate;
  }

  void _showSavedSnackBar({
    required String label,
    VoidCallback? onOpen,
  }) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).hideCurrentSnackBar();
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(
          label,
          maxLines: 2,
          overflow: TextOverflow.ellipsis,
          style: const TextStyle(color: Colors.white, fontSize: 13),
        ),
        backgroundColor: const Color(0xFF18181B),
        behavior: SnackBarBehavior.floating,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(12),
          side: const BorderSide(color: Color(0xFF27272A)),
        ),
        duration: const Duration(seconds: 5),
        action: onOpen == null
            ? null
            : SnackBarAction(
                label: 'Open',
                textColor: _emerald,
                onPressed: onOpen,
              ),
      ),
    );
  }

  String _sanitizeFileName(String rawFileName) {
    final sanitized =
        rawFileName.replaceAll(RegExp(r'[\\/:*?"<>|]'), '_').trim();
    return sanitized.isEmpty ? 'cloudguard_download' : sanitized;
  }

  Future<String> _buildTempFilePath(String rawFileName) async {
    final tempDir = await getTemporaryDirectory();
    final safeName = _sanitizeFileName(rawFileName);
    return '${tempDir.path}${Platform.pathSeparator}${DateTime.now().millisecondsSinceEpoch}_$safeName';
  }

  String? _extractFileNameFromDisposition(String? disp) {
    if (disp == null || disp.isEmpty) return null;
    final utfMatch =
        RegExp(r"filename\*=UTF-8''([^;]+)", caseSensitive: false)
            .firstMatch(disp);
    if (utfMatch != null && utfMatch.group(1) != null) {
      return Uri.decodeComponent(utfMatch.group(1)!);
    }
    final asciiMatch =
        RegExp(r'filename="?([^";]+)"?', caseSensitive: false).firstMatch(disp);
    if (asciiMatch != null && asciiMatch.group(1) != null) {
      return asciiMatch.group(1)!;
    }
    return null;
  }

  String _extractFileNameFromUrl(String rawUrl) {
    try {
      final uri = Uri.parse(rawUrl);
      if (uri.path.contains('/api/payments/invoice/') &&
          uri.pathSegments.isNotEmpty) {
        return 'CloudGuard_Invoice_${uri.pathSegments.last}.pdf';
      }
      final dispName = _extractFileNameFromDisposition(
        uri.queryParameters['response-content-disposition'],
      );
      if (dispName != null && dispName.isNotEmpty) {
        return dispName;
      }
      if (uri.pathSegments.isNotEmpty) {
        return Uri.decodeComponent(uri.pathSegments.last);
      }
    } catch (_) {}
    return 'cloudguard_download';
  }

  Future<void> _retryLoad() async {
    setState(() {
      _hasNetworkError = false;
      _errorMessage = null;
    });
    await _controller.reload();
  }

  Future<bool> _tryCloseWebOverlayOrDrawer() async {
    if (_hasNetworkError) return false;
    try {
      final result = await _controller.runJavaScriptReturningResult(
        'window.__cgHandleBackPress ? window.__cgHandleBackPress() : false;',
      );
      if (result == true) return true;
      final str = result.toString().trim().toLowerCase();
      return str == 'true' || str == '"true"';
    } catch (_) {
      return false;
    }
  }

  void _handleFastScrollChannelMessage(JavaScriptMessage message) {
    if (!mounted) return;
    try {
      final decoded = jsonDecode(message.message);
      if (decoded is! Map) return;
      final eligible = decoded['eligible'] == true;
      final scrollActive = decoded['scrollActive'] == true;
      final frac = (decoded['frac'] is num)
          ? (decoded['frac'] as num).toDouble().clamp(0.0, 1.0)
          : _fastScrollFraction;
      final label = (decoded['label'] ?? '').toString().trim();

      final nextSections = <_FastScrollSection>[];
      final rawSections = decoded['sections'];
      if (rawSections is List) {
        for (final entry in rawSections) {
          if (entry is Map) {
            final sFrac = (entry['frac'] is num)
                ? (entry['frac'] as num).toDouble().clamp(0.0, 1.0)
                : 0.0;
            final sLabel = (entry['label'] ?? '').toString().trim();
            if (sLabel.isNotEmpty) {
              nextSections.add(_FastScrollSection(frac: sFrac, label: sLabel));
            }
          }
        }
      }

      final nextMarkers = <_FastScrollSection>[];
      final rawMarkers = decoded['markers'];
      if (rawMarkers is List) {
        for (final entry in rawMarkers) {
          if (entry is Map) {
            final mFrac = (entry['frac'] is num)
                ? (entry['frac'] as num).toDouble().clamp(0.0, 1.0)
                : 0.0;
            final mLabel = (entry['label'] ?? '').toString().trim();
            if (mLabel.isNotEmpty) {
              nextMarkers.add(_FastScrollSection(frac: mFrac, label: mLabel));
            }
          }
        }
      }

      if (!eligible) {
        _fastScrollHideTimer?.cancel();
        if (_fastScrollEligible || _fastScrollVisible) {
          setState(() {
            _fastScrollEligible = false;
            _fastScrollVisible = false;
            _isFastScrubbing = false;
            _fastScrollSections = const <_FastScrollSection>[];
            _fastScrollMarkers = const <_FastScrollSection>[];
          });
        }
        return;
      }

      setState(() {
        _fastScrollEligible = true;
        if (!_isFastScrubbing) {
          _fastScrollFraction = frac;
          if (label.isNotEmpty) {
            _fastScrollLabel = label;
          } else if (nextSections.isNotEmpty) {
            _fastScrollLabel = _resolveLabelForFraction(frac, nextSections);
          } else {
            _fastScrollLabel = '';
          }
        }
        _fastScrollSections = nextSections;
        _fastScrollMarkers = nextMarkers;
        if (scrollActive) {
          _fastScrollVisible = true;
        }
      });

      if (scrollActive && !_isFastScrubbing) {
        _scheduleFastScrollAutoHide();
      }
    } catch (_) {}
  }

  String _resolveLabelForFraction(
    double frac,
    List<_FastScrollSection> sections,
  ) {
    if (sections.isEmpty) return '';
    var resolved = sections.first.label;
    for (final s in sections) {
      if (s.frac <= frac + 0.008) {
        resolved = s.label;
      } else {
        break;
      }
    }
    return resolved;
  }

  void _scheduleFastScrollAutoHide() {
    _fastScrollHideTimer?.cancel();
    _fastScrollHideTimer = Timer(const Duration(milliseconds: 1500), () {
      if (!mounted || _isFastScrubbing) return;
      setState(() {
        _fastScrollVisible = false;
      });
    });
  }

  void _dispatchWebFastScroll(double frac) {
    final clamped = frac.clamp(0.0, 1.0);
    if (_fastScrollJsInFlight) {
      _pendingFastScrollFrac = clamped;
      return;
    }
    _fastScrollJsInFlight = true;
    _controller
        .runJavaScript(
          'window.__cgFastScrollToFraction && '
          'window.__cgFastScrollToFraction(${clamped.toStringAsFixed(5)});',
        )
        .whenComplete(() {
      _fastScrollJsInFlight = false;
      final queued = _pendingFastScrollFrac;
      _pendingFastScrollFrac = null;
      if (queued != null && mounted) {
        _dispatchWebFastScroll(queued);
      }
    });
  }

  void _setWebFastScrubbing(bool active) {
    unawaited(
      _controller.runJavaScript(
        'window.__cgSetFastScrubbing && '
        'window.__cgSetFastScrubbing(${active ? 'true' : 'false'});',
      ),
    );
  }

  Future<String?> _readWebViewLocalToken() async {
    try {
      final raw = await _controller.runJavaScriptReturningResult(
        '(function(){ try { return localStorage.getItem("token") || ""; } catch(_) { return ""; } })()',
      );
      final str = raw.toString().trim();
      final cleaned =
          (str.startsWith('"') && str.endsWith('"') && str.length >= 2)
              ? str.substring(1, str.length - 1)
              : str;
      if (cleaned.isEmpty ||
          cleaned == 'null' ||
          cleaned == 'undefined' ||
          cleaned == 'cookie-session') {
        return null;
      }
      return cleaned;
    } catch (_) {
      return null;
    }
  }

  Future<void> _persistAuthSessionToWebView(
    String? token,
    Map<String, dynamic> userMap,
  ) async {
    try {
      final tokenJs = (token != null && token.isNotEmpty)
          ? 'localStorage.setItem("token", ${jsonEncode(token)});'
          : 'localStorage.removeItem("token");';
      final userJs = jsonEncode(jsonEncode(userMap));
      await _controller.runJavaScript(
        'try {'
        '  localStorage.setItem("cg_session_active", "1");'
        '  $tokenJs'
        '  sessionStorage.removeItem("token");'
        '  localStorage.setItem("user", $userJs);'
        '  window.dispatchEvent(new Event("cloudguard:auth-changed"));'
        '  window.dispatchEvent(new Event("auth-change"));'
        '  window.dispatchEvent(new Event("storage"));'
        '} catch(_) {}',
      );
    } catch (_) {}
  }

  void _handleGoogleAuthChannelMessage(JavaScriptMessage message) {
    if (!mounted) return;
    try {
      final decoded = jsonDecode(message.message);
      if (decoded is! Map) return;
      final action = (decoded['action'] ?? '').toString();
      if (action == 'signIn') {
        unawaited(
          _triggerNativeGoogleSignInFromWebView(
            sourceHref: (decoded['href'] ?? '').toString(),
          ),
        );
      } else if (action == 'signOut') {
        unawaited(_googleAuthService.signOutGoogleOnly());
      }
    } catch (_) {}
  }

  Future<void> _triggerNativeGoogleSignInFromWebView({
    String sourceHref = '',
  }) async {
    if (!mounted || _nativeGoogleAuthInFlight) return;
    _nativeGoogleAuthInFlight = true;
    try {
      final res = await _googleAuthService.pickAccountAndSignIn(
        context: context,
        switchAccount: false,
      );
      if (!mounted) return;

      if (res.cancelled) return;
      if (!res.succeeded) {
        final msg = res.errorMessage ?? 'Google Sign-In failed.';
        ScaffoldMessenger.of(context)
          ..hideCurrentSnackBar()
          ..showSnackBar(
            SnackBar(
              content: Text(msg, style: const TextStyle(color: Colors.white)),
              backgroundColor: const Color(0xFF991B1B),
              behavior: SnackBarBehavior.floating,
            ),
          );
        return;
      }

      if (_awaitingShareSignIn && _stagedShareItems.isNotEmpty) {
        _shareAuthPollTimer?.cancel();
        _shareAuthPollTimer = null;
        setState(() {
          _awaitingShareSignIn = false;
          _showShareUploadSheet = true;
        });
      }

      String destPath = '/dashboard';
      try {
        final uri = sourceHref.isNotEmpty
            ? Uri.tryParse(sourceHref)
            : Uri.tryParse((await _controller.currentUrl()) ?? '');
        final redirect = uri?.queryParameters['redirect']?.trim() ?? '';
        if (redirect.startsWith('/') && !redirect.startsWith('//')) {
          destPath = redirect;
        }
      } catch (_) {}

      final targetUri = Uri.parse('https://cloudguard.site$destPath');
      await _controller.loadRequest(targetUri);
    } finally {
      _nativeGoogleAuthInFlight = false;
    }
  }

  Future<GoogleAuthResult> _handleShareNativeGoogleSignIn(
    BuildContext sheetContext, {
    bool switchAccount = false,
  }) async {
    return _googleAuthService.pickAccountAndSignIn(
      context: sheetContext,
      switchAccount: switchAccount,
    );
  }

  Future<void> _clearWebViewLocalSession() async {
    try {
      await _controller.runJavaScript(
        'try { localStorage.removeItem("token"); '
        'localStorage.removeItem("user"); '
        'localStorage.removeItem("cg_session_active"); } catch(_) {}',
      );
    } catch (_) {}
  }

  void _cancelActivePaymentVerification() {
    _checkoutEpoch++;
    _resumePaymentVerifyTimer?.cancel();
    _resumePaymentVerifyTimer = null;
    for (final completer in _paymentVerifyCompleters.values) {
      if (!completer.isCompleted) {
        completer.complete(<String, dynamic>{'paid': false, 'status': 'CANCELLED'});
      }
    }
    _paymentVerifyCompleters.clear();
    if (mounted && _isVerifyingPayment) {
      setState(() {
        _isVerifyingPayment = false;
      });
    } else {
      _isVerifyingPayment = false;
    }
  }

  Future<dynamic> _handleDownloadsChannelCall(MethodCall call) async {
    if (call.method == 'onPaymentReturn') {
      final args = call.arguments;
      final rawOrderId = args is Map ? (args['orderId'] ?? '').toString().trim() : '';
      final fallbackOrderId = (_activeCheckoutMeta?['orderId'] ?? '').toString().trim();
      final orderId = rawOrderId.isNotEmpty ? rawOrderId : fallbackOrderId;
      _cancelActivePaymentVerification();
      if (orderId.isNotEmpty) {
        unawaited(_verifyActiveCashfreeCheckout(orderId, triggeredByDeepLink: true));
      } else if (_activeCheckoutMeta != null && mounted) {
        setState(() => _activeCheckoutMeta = null);
      }
    }
    return null;
  }

  Future<void> _checkPendingPaymentReturn() async {
    if (!Platform.isAndroid) return;
    try {
      final res = await _downloadsChannel.invokeMethod<dynamic>('consumePendingPaymentReturn');
      if (res is Map && res['hasPending'] == true) {
        final orderId = (res['orderId'] ?? '').toString().trim();
        if (orderId.isNotEmpty) {
          unawaited(_verifyActiveCashfreeCheckout(orderId, triggeredByDeepLink: true));
        }
      }
    } catch (_) {}
  }

  void _handlePaymentChannelMessage(JavaScriptMessage message) {
    try {
      final decoded = jsonDecode(message.message);
      if (decoded is! Map) return;
      final type = (decoded['type'] ?? '').toString().trim();
      if (type == 'verifyResult') {
        final reqId = (decoded['reqId'] ?? '').toString().trim();
        final completer = _paymentVerifyCompleters.remove(reqId);
        if (completer != null && !completer.isCompleted) {
          completer.complete(Map<String, dynamic>.from(decoded));
        }
        return;
      }
      if (type == 'startNativeCheckout' ||
          type == 'openCheckout' ||
          (decoded['orderId'] != null &&
              (decoded['paymentSessionId'] != null || decoded['url'] != null))) {
        final orderId = (decoded['orderId'] ?? '').toString().trim();
        final paymentSessionId = (decoded['paymentSessionId'] ?? '').toString().trim();
        final environment = (decoded['environment'] ?? 'production').toString().trim();
        final planName = (decoded['planName'] ?? 'Pro Vault').toString().trim();
        final storageGB = (decoded['storageGB'] is num)
            ? (decoded['storageGB'] as num).toInt()
            : int.tryParse((decoded['storageGB'] ?? '100').toString()) ?? 100;
        final billingCycle = (decoded['billingCycle'] ?? 'monthly').toString().trim();
        final explicitUrl = (decoded['url'] ?? '').toString().trim();

        if (orderId.isEmpty || (paymentSessionId.isEmpty && explicitUrl.isEmpty)) {
          return;
        }
        unawaited(
          _startCustomTabCheckout(
            orderId: orderId,
            paymentSessionId: paymentSessionId,
            environment: environment,
            planName: planName,
            storageGB: storageGB,
            billingCycle: billingCycle,
            explicitUrl: explicitUrl,
          ),
        );
      }
    } catch (err) {
      debugPrint('Failed to parse CloudGuardPayment message: $err');
    }
  }

  Future<void> _startCustomTabCheckout({
    required String orderId,
    required String paymentSessionId,
    required String environment,
    required String planName,
    required int storageGB,
    required String billingCycle,
    String explicitUrl = '',
  }) async {
    _cancelActivePaymentVerification();
    _activeCheckoutMeta = <String, dynamic>{
      'orderId': orderId,
      'planName': planName,
      'storageGB': storageGB,
      'billingCycle': billingCycle,
      'startedAt': DateTime.now().millisecondsSinceEpoch,
    };

    bool launched = false;
    if (Platform.isAndroid) {
      try {
        launched =
            await _downloadsChannel.invokeMethod<bool>(
              'openCheckoutCustomTab',
              <String, dynamic>{
                'url': explicitUrl,
                'paymentSessionId': paymentSessionId,
                'environment': environment,
                'orderId': orderId,
              },
            ) ??
            false;
      } catch (err) {
        debugPrint('openCheckoutCustomTab error: $err');
      }
    }

    if (!launched) {
      _activeCheckoutMeta = null;
      if (mounted) {
        ScaffoldMessenger.of(context)
          ..hideCurrentSnackBar()
          ..showSnackBar(
            SnackBar(
              content: const Text(
                'Unable to open secure checkout browser.',
                style: TextStyle(color: Color(0xFFFAFAFA), fontSize: 13),
              ),
              backgroundColor: const Color(0xFF171717),
              behavior: SnackBarBehavior.floating,
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(12),
                side: const BorderSide(color: Color(0xFF262626)),
              ),
            ),
          );
      }
    }
  }

  Future<void> _verifyActiveCashfreeCheckout(
    String orderId, {
    required bool triggeredByDeepLink,
  }) async {
    final trimmedOrderId = orderId.trim();
    if (trimmedOrderId.isEmpty || _isVerifyingPayment || !mounted) return;

    final int verifyEpoch = _checkoutEpoch;
    final int maxRetries = triggeredByDeepLink ? 3 : 0;
    final Duration verifyTimeout = triggeredByDeepLink
        ? const Duration(seconds: 12)
        : const Duration(seconds: 5);

    final planMeta = Map<String, dynamic>.from(
      _activeCheckoutMeta ??
          <String, dynamic>{
            'orderId': trimmedOrderId,
            'planName': 'Pro Vault',
            'storageGB': 100,
            'billingCycle': 'monthly',
          },
    );
    setState(() {
      _isVerifyingPayment = true;
    });

    bool isPaid = false;
    String status = '';
    try {
      final reqId = 'pay_${++_paymentVerifySeq}_${DateTime.now().millisecondsSinceEpoch}';
      final completer = Completer<Map<String, dynamic>>();
      _paymentVerifyCompleters[reqId] = completer;

      await _controller.runJavaScript(
        'window.__cgVerifyCashfreeOrder && '
        'window.__cgVerifyCashfreeOrder(${jsonEncode(reqId)}, ${jsonEncode(trimmedOrderId)}, ${jsonEncode(jsonEncode(planMeta))}, $maxRetries);',
      );

      final result = await completer.future.timeout(
        verifyTimeout,
        onTimeout: () {
          _paymentVerifyCompleters.remove(reqId);
          return <String, dynamic>{'paid': false, 'status': 'TIMEOUT'};
        },
      );
      isPaid = result['paid'] == true;
      status = (result['status'] ?? '').toString().toUpperCase();
    } catch (err) {
      debugPrint('Payment verification error: $err');
    }

    if (!mounted || verifyEpoch != _checkoutEpoch) return;
    _activeCheckoutMeta = null;
    setState(() {
      _isVerifyingPayment = false;
    });

    if (isPaid) {
      try {
        await _controller.loadRequest(
          Uri.parse('https://cloudguard.site/dashboard?upgraded=true'),
        );
      } catch (_) {}
    } else {
      final String msg;
      if (triggeredByDeepLink) {
        msg = (status == 'ACTIVE' || status == 'PENDING' || status == 'TIMEOUT')
            ? 'Payment is still confirming. Check Settings if your plan does not update shortly.'
            : 'Payment cancelled';
      } else {
        msg = 'Payment cancelled';
      }
      ScaffoldMessenger.of(context)
        ..hideCurrentSnackBar()
        ..showSnackBar(
          SnackBar(
            content: Text(
              msg,
              style: const TextStyle(color: Color(0xFFFAFAFA), fontSize: 13),
            ),
            backgroundColor: const Color(0xFF171717),
            behavior: SnackBarBehavior.floating,
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(12),
              side: const BorderSide(color: Color(0xFF262626)),
            ),
          ),
        );
    }
  }

  Future<dynamic> _handleShareChannelCall(MethodCall call) async {
    if (call.method == 'onSharedFilesReceived') {
      _applyIncomingSharedPayload(call.arguments);
    }
    return null;
  }

  Future<void> _checkPendingSharedFiles() async {
    if (!Platform.isAndroid) return;
    try {
      final raw = await _shareChannel.invokeMethod<dynamic>('getPendingSharedFiles');
      _applyIncomingSharedPayload(raw);
    } catch (_) {}
  }

  void _applyIncomingSharedPayload(dynamic raw) {
    if (!mounted || raw is! List || raw.isEmpty) return;
    final parsed = raw
        .whereType<Map>()
        .map((m) => SharedUploadItem.fromMap(m))
        .where((item) => item.path.isNotEmpty && item.size > 0)
        .toList();
    if (parsed.isEmpty) return;

    _shareAuthPollTimer?.cancel();
    setState(() {
      _stagedShareItems = parsed;
      _awaitingShareSignIn = false;
      _showShareUploadSheet = true;
    });
  }

  Future<void> _handleShareRequestSignIn() async {
    if (!mounted) return;
    setState(() {
      _showShareUploadSheet = false;
      _awaitingShareSignIn = true;
    });
    try {
      await _controller.loadRequest(Uri.parse('https://cloudguard.site/login'));
    } catch (_) {}

    _shareAuthPollTimer?.cancel();
    _shareAuthPollTimer = Timer.periodic(
      const Duration(milliseconds: 1500),
      (_) => unawaited(_verifyAndResumeShareAfterSignIn()),
    );
  }

  Future<void> _verifyAndResumeShareAfterSignIn() async {
    if (!mounted || !_awaitingShareSignIn || _stagedShareItems.isEmpty) {
      _shareAuthPollTimer?.cancel();
      return;
    }
    if (_checkingShareAuthNow) return;
    _checkingShareAuthNow = true;
    try {
      final user = await _shareUploadService.fetchCurrentUser();
      if (user != null && mounted && _awaitingShareSignIn) {
        _shareAuthPollTimer?.cancel();
        _shareAuthPollTimer = null;
        setState(() {
          _awaitingShareSignIn = false;
          _showShareUploadSheet = true;
        });
      }
    } catch (_) {
    } finally {
      _checkingShareAuthNow = false;
    }
  }

  Future<void> _handleShareDismissed() async {
    _shareAuthPollTimer?.cancel();
    _shareAuthPollTimer = null;
    await _shareUploadService.clearStaging();
    if (mounted) {
      setState(() {
        _showShareUploadSheet = false;
        _awaitingShareSignIn = false;
        _stagedShareItems = <SharedUploadItem>[];
      });
    }
    try {
      await _shareChannel.invokeMethod<bool>('closeShareHost');
    } catch (_) {}
  }

  Future<void> _handleShareUploadCompleted(ShareUploadBatchResult result) async {
    _shareAuthPollTimer?.cancel();
    _shareAuthPollTimer = null;
    if (mounted) {
      setState(() {
        _showShareUploadSheet = false;
        _awaitingShareSignIn = false;
        _stagedShareItems = <SharedUploadItem>[];
      });

      final String message;
      final Color bgColor;
      if (result.malwareBlocked.isNotEmpty) {
        message = result.uploadedCount > 0
            ? 'Uploaded ${result.uploadedCount} file(s). Blocked threat: ${result.malwareBlocked.first}'
            : result.malwareBlocked.first;
        bgColor = const Color(0xFF991B1B);
      } else if (result.errors.isNotEmpty) {
        message =
            'Uploaded ${result.uploadedCount} file(s), ${result.errors.length} failed.';
        bgColor = const Color(0xFFB45309);
      } else {
        message = result.uploadedCount == 1
            ? 'Uploaded 1 file to CloudGuard'
            : 'Uploaded ${result.uploadedCount} files to CloudGuard';
        bgColor = const Color(0xFF065F46);
      }

      ScaffoldMessenger.of(context)
        ..hideCurrentSnackBar()
        ..showSnackBar(
          SnackBar(
            content: Text(message, style: const TextStyle(color: Colors.white)),
            backgroundColor: bgColor,
            duration: const Duration(seconds: 4),
            behavior: SnackBarBehavior.floating,
          ),
        );
    }

    try {
      await _controller.runJavaScript(
        'try {'
        '  window.dispatchEvent(new CustomEvent("cloudguard:refresh-files"));'
        '  if (window.location.pathname.indexOf("/dashboard") === 0) {'
        '    setTimeout(function() { window.location.reload(); }, 350);'
        '  }'
        '} catch(_) {}',
      );
    } catch (_) {}
  }

  Future<void> _handleSystemBack() async {
    if (_showShareUploadSheet) {
      await _handleShareDismissed();
      return;
    }
    if (await _tryCloseWebOverlayOrDrawer()) {
      return;
    }
    if (await _controller.canGoBack()) {
      await _controller.goBack();
      return;
    }

    final now = DateTime.now();
    if (_lastBackPressedAt == null ||
        now.difference(_lastBackPressedAt!) > const Duration(seconds: 2)) {
      _lastBackPressedAt = now;
      if (mounted) {
        ScaffoldMessenger.of(context)
          ..hideCurrentSnackBar()
          ..showSnackBar(
            const SnackBar(
              content: Text('Press back again to exit'),
              duration: Duration(seconds: 2),
              behavior: SnackBarBehavior.floating,
            ),
          );
      }
      return;
    }

    await SystemNavigator.pop();
  }

  @override
  Widget build(BuildContext context) {
    final brightness = MediaQuery.platformBrightnessOf(context);
    final overlayStyle = _cloudGuardOverlayStyle(brightness);
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: overlayStyle,
      child: PopScope(
        canPop: false,
        onPopInvokedWithResult: (didPop, _) async {
          if (didPop) return;
          await _handleSystemBack();
        },
        child: Scaffold(
          backgroundColor:
              brightness == Brightness.dark ? _bgDark : const Color(0xFFFFFFFF),
          body: Stack(
            fit: StackFit.expand,
            children: [
              SafeArea(
                top: true,
                bottom: false,
                child: Stack(
                children: [
                  if (_hasNetworkError)
                    _buildOfflineView()
                  else
                    _buildWebView(),
                  if (!_hasNetworkError &&
                      !_isVideoOverlayOpen &&
                      !_isGalleryOverlayOpen &&
                      !_showShareUploadSheet &&
                      _fastScrollEligible)
                    _buildFastScrollOverlay(),
                  if (_awaitingShareSignIn &&
                      !_showShareUploadSheet &&
                      _stagedShareItems.isNotEmpty)
                    Positioned(
                      left: 12,
                      right: 12,
                      bottom: 14,
                      child: Material(
                        color: const Color(0xF2191C24),
                        borderRadius: BorderRadius.circular(14),
                        elevation: 8,
                        child: Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 14,
                            vertical: 10,
                          ),
                          decoration: BoxDecoration(
                            borderRadius: BorderRadius.circular(14),
                            border: Border.all(
                              color: _emerald.withValues(alpha: 0.45),
                            ),
                          ),
                          child: Row(
                            children: [
                              const Icon(
                                Icons.cloud_upload_outlined,
                                color: _emerald,
                                size: 20,
                              ),
                              const SizedBox(width: 10),
                              Expanded(
                                child: Text(
                                  'Sign in to upload ${_stagedShareItems.length} '
                                  'shared ${_stagedShareItems.length == 1 ? 'file' : 'files'}',
                                  style: const TextStyle(
                                    color: Colors.white,
                                    fontSize: 13,
                                    fontWeight: FontWeight.w500,
                                  ),
                                ),
                              ),
                              TextButton(
                                onPressed: () {
                                  setState(() {
                                    _awaitingShareSignIn = false;
                                    _showShareUploadSheet = true;
                                  });
                                },
                                child: const Text('Back'),
                              ),
                              TextButton(
                                onPressed: _handleShareDismissed,
                                style: TextButton.styleFrom(
                                  foregroundColor: const Color(0xFFFCA5A5),
                                ),
                                child: const Text('Cancel'),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),
                  if (_showShareUploadSheet && _stagedShareItems.isNotEmpty)
                    Positioned.fill(
                      child: ShareUploadSheet(
                        items: _stagedShareItems,
                        service: _shareUploadService,
                        onNativeGoogleSignIn: _handleShareNativeGoogleSignIn,
                        onRequestSignIn: _handleShareRequestSignIn,
                        onDismissed: _handleShareDismissed,
                        onUploadCompleted: _handleShareUploadCompleted,
                      ),
                    ),
                  if (_isVerifyingPayment)
                    Positioned.fill(
                      child: ColoredBox(
                        color: const Color(0xD909090B),
                        child: Center(
                          child: Container(
                            margin: const EdgeInsets.symmetric(horizontal: 32),
                            padding: const EdgeInsets.symmetric(
                              horizontal: 24,
                              vertical: 22,
                            ),
                            decoration: BoxDecoration(
                              color: const Color(0xFF141414),
                              borderRadius: BorderRadius.circular(16),
                              border: Border.all(
                                color: const Color(0xFF27272A),
                              ),
                            ),
                            child: const Column(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                SizedBox(
                                  width: 28,
                                  height: 28,
                                  child: CircularProgressIndicator(
                                    strokeWidth: 2.6,
                                    color: _emerald,
                                  ),
                                ),
                                SizedBox(height: 16),
                                Text(
                                  'Verifying payment...',
                                  style: TextStyle(
                                    color: Color(0xFFFAFAFA),
                                    fontSize: 15,
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                                SizedBox(height: 6),
                                Text(
                                  'Confirming your Vault plan activation',
                                  textAlign: TextAlign.center,
                                  style: TextStyle(
                                    color: Color(0xFFA1A1AA),
                                    fontSize: 12.5,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ),
                    ),
                ],
              ),
            ),
            if (!_hasNetworkError && !_initialLaunchFadeComplete)
              Positioned.fill(
                child: IgnorePointer(
                  ignoring: !_isInitialLaunchLoading,
                  child: AnimatedOpacity(
                    opacity: _isInitialLaunchLoading ? 1.0 : 0.0,
                    duration: const Duration(milliseconds: 200),
                    curve: Curves.easeOut,
                    onEnd: () {
                      if (!_isInitialLaunchLoading && mounted) {
                        setState(() => _initialLaunchFadeComplete = true);
                      }
                    },
                    child: ColoredBox(
                      color: const Color(0xFF000000),
                      child: Center(
                        child: Image.memory(
                          _resolvedSplashLogoBytes,
                          width: 112,
                          height: 112,
                          fit: BoxFit.contain,
                          gaplessPlayback: true,
                        ),
                      ),
                    ),
                  ),
                ),
              ),
          ],
        ),
      ),
    ),
    );
  }

  Widget _buildFastScrollOverlay() {
    const double thumbHitSize = 48.0;
    const double thumbVisualSize = 40.0;
    final bool showRail = _fastScrollVisible || _isFastScrubbing;

    return Positioned(
      top: 66,
      bottom: 24,
      right: 0,
      width: 240,
      child: LayoutBuilder(
        builder: (context, constraints) {
          final double maxH = constraints.maxHeight;
          if (maxH <= thumbHitSize) {
            return const SizedBox.shrink();
          }
          final double usableH = maxH - thumbHitSize;
          final double thumbTop =
              (_fastScrollFraction.clamp(0.0, 1.0) * usableH).clamp(0.0, usableH);
          final double thumbCenterY = thumbTop + thumbHitSize / 2;
          final String activeLabel = _fastScrollLabel.isNotEmpty
              ? _fastScrollLabel
              : _resolveLabelForFraction(
                  _fastScrollFraction,
                  _fastScrollSections,
                );

          void applyDragTop(double nextTop) {
            final double clampedTop = nextTop.clamp(0.0, usableH);
            final double nextFrac = (clampedTop / usableH).clamp(0.0, 1.0);
            final String nextLabel = _fastScrollSections.isNotEmpty
                ? _resolveLabelForFraction(nextFrac, _fastScrollSections)
                : _fastScrollLabel;
            setState(() {
              _fastScrollVisible = true;
              _fastScrollDragY = clampedTop;
              _fastScrollFraction = nextFrac;
              _fastScrollLabel = nextLabel;
            });
            _dispatchWebFastScroll(nextFrac);
          }

          return Stack(
            clipBehavior: Clip.none,
            children: [
              // Non-interactive rail track, section markers, and active date bubble
              Positioned.fill(
                child: IgnorePointer(
                  ignoring: true,
                  child: AnimatedOpacity(
                    opacity: showRail ? 1.0 : 0.0,
                    duration: Duration(milliseconds: showRail ? 160 : 240),
                    curve: Curves.easeOut,
                    child: Stack(
                      clipBehavior: Clip.none,
                      children: [
                        if (_isFastScrubbing)
                          Positioned(
                            top: thumbHitSize / 2,
                            bottom: thumbHitSize / 2,
                            right: 21,
                            width: 2,
                            child: DecoratedBox(
                              decoration: BoxDecoration(
                                color: Colors.white.withValues(alpha: 0.14),
                                borderRadius: BorderRadius.circular(1),
                              ),
                            ),
                          ),
                        if (_fastScrollMarkers.isNotEmpty && _isFastScrubbing)
                          for (final marker in _fastScrollMarkers)
                            if (((marker.frac * usableH + thumbHitSize / 2) -
                                        thumbCenterY)
                                    .abs() >
                                28)
                              Positioned(
                                top: (marker.frac * usableH +
                                        thumbHitSize / 2 -
                                        9)
                                    .clamp(0.0, maxH - 18),
                                right: 48,
                                child: Container(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 7,
                                    vertical: 2,
                                  ),
                                  decoration: BoxDecoration(
                                    color: const Color(0xCC18181B),
                                    borderRadius: BorderRadius.circular(8),
                                    border: Border.all(
                                      color: Colors.white.withValues(alpha: 0.10),
                                    ),
                                  ),
                                  child: Text(
                                    marker.label,
                                    style: const TextStyle(
                                      color: Color(0xFFD4D4D8),
                                      fontSize: 10,
                                      fontWeight: FontWeight.w600,
                                      height: 1.2,
                                    ),
                                  ),
                                ),
                              ),
                        if (_isFastScrubbing && activeLabel.isNotEmpty)
                          Positioned(
                            top: (thumbCenterY - 18).clamp(0.0, maxH - 36),
                            right: 54,
                            child: Container(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 14,
                                vertical: 8,
                              ),
                              decoration: BoxDecoration(
                                color: const Color(0xF218181B),
                                borderRadius: BorderRadius.circular(20),
                                border: Border.all(
                                  color: Colors.white.withValues(alpha: 0.16),
                                ),
                                boxShadow: const [
                                  BoxShadow(
                                    color: Color(0x73000000),
                                    blurRadius: 12,
                                    offset: Offset(0, 4),
                                  ),
                                ],
                              ),
                              child: Text(
                                activeLabel,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(
                                  color: Colors.white,
                                  fontSize: 13,
                                  fontWeight: FontWeight.w600,
                                  letterSpacing: 0.1,
                                ),
                              ),
                            ),
                          ),
                      ],
                    ),
                  ),
                ),
              ),
              // Strictly isolated 48x48 draggable thumb target (only active when visible)
              if (showRail)
                Positioned(
                  top: thumbTop,
                  right: 2,
                  width: thumbHitSize,
                  height: thumbHitSize,
                  child: GestureDetector(
                    behavior: HitTestBehavior.opaque,
                    onVerticalDragStart: (_) {
                      _fastScrollHideTimer?.cancel();
                      HapticFeedback.selectionClick();
                      setState(() {
                        _isFastScrubbing = true;
                        _fastScrollVisible = true;
                        _fastScrollDragY = thumbTop;
                      });
                      _setWebFastScrubbing(true);
                    },
                    onVerticalDragUpdate: (details) {
                      applyDragTop(_fastScrollDragY + details.delta.dy);
                    },
                    onVerticalDragEnd: (_) {
                      setState(() {
                        _isFastScrubbing = false;
                      });
                      _setWebFastScrubbing(false);
                      _scheduleFastScrollAutoHide();
                    },
                    onVerticalDragCancel: () {
                      setState(() {
                        _isFastScrubbing = false;
                      });
                      _setWebFastScrubbing(false);
                      _scheduleFastScrollAutoHide();
                    },
                    child: Center(
                      child: AnimatedContainer(
                        duration: const Duration(milliseconds: 120),
                        width: thumbVisualSize,
                        height: thumbVisualSize,
                        decoration: BoxDecoration(
                          color: _isFastScrubbing
                              ? const Color(0xFF1F2937)
                              : const Color(0xEB27272A),
                          shape: BoxShape.circle,
                          border: Border.all(
                            color: _isFastScrubbing
                                ? _emerald.withValues(alpha: 0.85)
                                : Colors.white.withValues(alpha: 0.18),
                            width: _isFastScrubbing ? 1.5 : 1.0,
                          ),
                          boxShadow: const [
                            BoxShadow(
                              color: Color(0x80000000),
                              blurRadius: 10,
                              offset: Offset(0, 3),
                            ),
                          ],
                        ),
                        child: Icon(
                          Icons.unfold_more_rounded,
                          size: 21,
                          color: _isFastScrubbing ? _emerald : Colors.white,
                        ),
                      ),
                    ),
                  ),
                ),
            ],
          );
        },
      ),
    );
  }

  Widget _buildWebView() {
    if (Platform.isAndroid && _controller.platform is AndroidWebViewController) {
      return WebViewWidget.fromPlatformCreationParams(
        params: AndroidWebViewWidgetCreationParams(
          controller: _controller.platform,
          displayWithHybridComposition: true,
        ),
      );
    }
    return WebViewWidget.fromPlatformCreationParams(
      params: PlatformWebViewWidgetCreationParams(
        controller: _controller.platform,
      ),
    );
  }

  Widget _buildOfflineView() {
    return Container(
      color: _bgDark,
      width: double.infinity,
      padding: const EdgeInsets.all(24),
      child: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          const Icon(
            Icons.wifi_off_rounded,
            color: Color(0xFFEF4444),
            size: 48,
          ),
          const SizedBox(height: 16),
          const Text(
            'Connection Lost',
            style: TextStyle(
              color: Colors.white,
              fontSize: 18,
              fontWeight: FontWeight.w600,
            ),
          ),
          const SizedBox(height: 8),
          Text(
            _errorMessage ?? 'Unable to connect to CloudGuard.',
            textAlign: TextAlign.center,
            style: TextStyle(
              color: Colors.grey.shade400,
              fontSize: 13.5,
            ),
          ),
          const SizedBox(height: 20),
          ElevatedButton.icon(
            onPressed: _retryLoad,
            style: ElevatedButton.styleFrom(
              backgroundColor: _emerald,
              foregroundColor: Colors.black,
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(10),
              ),
            ),
            icon: const Icon(Icons.refresh_rounded),
            label: const Text(
              'Retry',
              style: TextStyle(fontWeight: FontWeight.w700),
            ),
          ),
        ],
      ),
    );
  }
}
