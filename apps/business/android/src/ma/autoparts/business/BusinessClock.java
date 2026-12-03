package ma.autoparts.business;

import android.content.Context;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.time.format.FormatStyle;

/** Uses the same pinned Moroccan transitions as the Business frontend. Stored UTC instants stay intact. */
final class BusinessClock {
    private final JSONArray until;
    private final JSONArray offsets;
    BusinessClock(Context context) throws Exception {
        try(InputStream input=context.getAssets().open("casablanca.json");ByteArrayOutputStream output=new ByteArrayOutputStream()){
            byte[] bytes=new byte[4096];int length;
            while((length=input.read(bytes))!=-1)output.write(bytes,0,length);
            JSONObject data=new JSONObject(output.toString("UTF-8"));
            until=data.getJSONArray("untilEpochMs");
            offsets=data.getJSONArray("utcOffsetMinutes");
        }
    }
    long wallClock(long instant) throws Exception {
        int low=0,high=until.length()-1;
        while(low<high){
            int middle=(low+high)/2;
            if(!until.isNull(middle)&&instant>=until.getLong(middle))low=middle+1;
            else high=middle;
        }
        return instant-Math.round(offsets.getDouble(low)*60000);
    }
    String format(String instant,String language) throws Exception {
        Instant shifted=Instant.ofEpochMilli(wallClock(Instant.parse(instant).toEpochMilli()));
        return DateTimeFormatter.ofLocalizedDateTime(FormatStyle.MEDIUM,FormatStyle.SHORT)
            .withLocale(Words.locale(language)).withZone(ZoneOffset.UTC).format(shifted);
    }
}
